import {
  expect,
  type BrowserContext,
  type Route,
  type WebSocketRoute,
} from '@playwright/test';
import { getOperationAST, Kind, parse } from 'graphql';

type Status = 'Creating' | 'Ready' | 'Error' | 'Stopped' | 'Deleting';

interface Machine {
  name: string;
  kind: 'machine' | 'container';
  protocol: 'RDP' | 'SSH';
  consoles?: { name: string; protocol: string }[];
  /** The word for the machine itself. */
  state: string;
  message: string;
  /** Its console can be opened while this is "Ready". */
  status: Status;
  consoleMessage: string;
  /** True lets the picture follow the size of the window. */
  canResize: boolean;
}

interface Lab {
  name: string;
  status: Status;
  message?: string;
  machines: Machine[];
  tasks: string[];
}

export function machine(name: string, changes: Partial<Machine> = {}): Machine {
  return {
    name,
    kind: 'machine',
    protocol: 'RDP',
    state: changes.kind === 'container' ? 'Ready' : 'Running',
    message: '',
    status: 'Ready',
    consoleMessage: '',
    canResize: false,
    ...changes,
  };
}

interface Operation {
  query: string;
  variables: Record<string, unknown>;
}

interface Subscription {
  socket: WebSocketRoute;
  id: string;
  field: string;
  lab: Lab;
}

const rangeId = 'range-1';

// What the player asks for, each with the argument that names the lab.
const queries = new Map([
  ['scenario', 'uuid'],
  ['rangeConsoles', 'scenarioId'],
  ['rangeVMs', 'scenarioId'],
  ['rangeContainers', 'scenarioId'],
]);
const subscriptions = new Map([
  ['scenarioUpdated', 'uuid'],
  ['rangeConsolesUpdated', 'scenarioId'],
  ['rangeVMsUpdated', 'scenarioId'],
  ['rangeContainersUpdated', 'scenarioId'],
  ['autoGraderResults', 'scenarioId'],
]);

/** The made-up servers that start labs. Every lab, machine and task has its name as its id. */
export class Labs {
  /** Change it before the lesson opens. */
  list: Lab[] = [
    {
      name: 'Practice lab',
      status: 'Ready',
      machines: [
        machine('Workstation'),
        machine('Server', { protocol: 'SSH' }),
        machine('Database', { kind: 'container', protocol: 'SSH' }),
      ],
      tasks: ['Find the file', 'Close the port'],
    },
  ];
  /** The answer to a request to start the lab. A number is an HTTP status. */
  startAnswer: 'ready' | 'scheduled' | 'none' | number = 'ready';
  startMessage?: string;
  /** The HTTP status of the answer when the player reads the lab. */
  accessStatus = 200;
  readonly startRequests: { classId?: string }[] = [];
  /** The requests for a part of a lab that get no answer but an error. */
  readonly failing = new Set<'scenario' | 'rangeVMs' | 'rangeContainers'>();
  private subscriptions: Subscription[] = [];

  constructor(private readonly unexpected: string[]) {}

  async serve(context: BrowserContext) {
    await context.route('https://labs.example.com/**', (route) =>
      this.answer(route),
    );
    await context.routeWebSocket('wss://labs.example.com/live', (socket) =>
      this.listen(socket),
    );
  }

  async setLabStatus(name: string, status: Status, message?: string) {
    const lab = this.list.find((entry) => entry.name === name);
    if (!lab) throw new Error(`There is no lab "${name}".`);
    Object.assign(lab, { status, message });
    await this.push(lab, 'scenarioUpdated', this.labFields(lab));
  }

  async setMachineStatus(name: string, status: Status, consoleMessage = '') {
    const { lab, found } = this.machineOf(name);
    Object.assign(found, { status, consoleMessage });
    await this.push(lab, 'rangeConsolesUpdated', this.consoleFields(found));
  }

  async setMachineState(name: string, state: string, message = '') {
    const { lab, found } = this.machineOf(name);
    Object.assign(found, { state, message });
    await this.push(
      lab,
      found.kind === 'machine' ? 'rangeVMsUpdated' : 'rangeContainersUpdated',
      this.machineFields(found),
    );
  }

  private machineOf(name: string) {
    for (const lab of this.list) {
      const found = lab.machines.find((entry) => entry.name === name);
      if (found) return { lab, found };
    }
    throw new Error(`There is no machine "${name}".`);
  }

  async finishTask(task: string, passed = true) {
    const lab = this.list.find(({ tasks }) => tasks.includes(task));
    if (!lab) throw new Error(`There is no task "${task}".`);
    await this.push(lab, 'autoGraderResults', {
      result: { success: passed },
      autoGrader: { uuid: task, name: task },
    });
  }

  /** Sends a live update once the player listens for it. */
  private async push(lab: Lab, field: string, value: object) {
    const listening = () =>
      this.subscriptions.filter(
        (entry) => entry.lab === lab && entry.field === field,
      );
    await expect.poll(() => listening().length).toBeGreaterThan(0);
    for (const { socket, id } of listening()) {
      const payload = { data: { [field]: value } };
      socket.send(JSON.stringify({ id, type: 'next', payload }));
    }
  }

  private listen(socket: WebSocketRoute) {
    socket.onMessage((text) => {
      const message: { type: string; id: string; payload: Operation } =
        JSON.parse(String(text));
      if (message.type === 'connection_init') {
        socket.send(JSON.stringify({ type: 'connection_ack' }));
      } else if (message.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong' }));
      } else if (message.type === 'subscribe') {
        const { id } = message;
        const found = this.find(subscriptions, message.payload);
        if (found) this.subscriptions.push({ socket, id, ...found });
      } else if (message.type === 'complete') {
        this.forget((entry) => entry.id === message.id);
      }
    });
    socket.onClose(() => this.forget((entry) => entry.socket === socket));
  }

  /** Finds what an operation asks for. One that the player should not send fails the test. */
  private find(known: Map<string, string>, { query, variables }: Operation) {
    let operation;
    try {
      operation = getOperationAST(parse(query));
    } catch (error) {
      this.unexpected.push(String(error));
      return undefined;
    }
    const root = operation?.selectionSet.selections[0];
    const field = root?.kind === Kind.FIELD ? root.name.value : '';
    const declared = new Map<string, unknown>();
    for (const { type, variable } of operation?.variableDefinitions ?? []) {
      const key = variable.name.value;
      const value = variables?.[key];
      if (type.kind === Kind.NON_NULL_TYPE && value == null) {
        this.unexpected.push(`Operation "${field}" is missing $${key}.`);
        return undefined;
      }
      declared.set(key, value);
    }
    const argument = (key: string) => {
      if (root?.kind !== Kind.FIELD) return undefined;
      const value = root.arguments?.find(
        ({ name }) => name.value === key,
      )?.value;
      return value?.kind === Kind.VARIABLE
        ? declared.get(value.name.value)
        : undefined;
    };
    const labKey = known.get(field);
    const lab =
      labKey &&
      argument('rangeId') === rangeId &&
      this.list.find(({ name }) => name === argument(labKey));
    if (lab) return { field, lab };
    this.unexpected.push(`Operation "${field}" ${JSON.stringify(variables)}`);
    return undefined;
  }

  private forget(isGone: (entry: Subscription) => boolean) {
    this.subscriptions = this.subscriptions.filter((entry) => !isGone(entry));
  }

  private answer(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = decodeURIComponent(url.pathname);
    const labPath = `/v1/manage/range/${rangeId}/scenarios`;
    const lab = this.list.find(({ name }) =>
      path.startsWith(`${labPath}/${name}`),
    );
    if (path === '/graph') return this.answerQuery(route);
    if (path === '/v1/cmi5/scenarios') return this.start(route);
    if (path.startsWith('/v1/cmi5/registration/')) {
      const accounts = this.list.map(({ name }) => ({
        username: 'learner',
        password: 'made-up-login',
        scenarioUUID: name,
      }));
      return route.fulfill({ json: accounts });
    }
    if (path === '/v1/manage/infrastructure/ranges') {
      return route.fulfill({ json: { data: [{ uuid: rangeId }] } });
    }
    if (path === labPath) {
      const name = url.searchParams.get('name');
      const found = this.list.filter((entry) => entry.name === name);
      return route.fulfill({ json: { data: found.map(this.labFields) } });
    }
    if (lab && path.endsWith('/auto-graders')) {
      const data = lab.tasks.map((name) => ({ uuid: name, name }));
      const totalCount = data.length;
      return route.fulfill({
        json: { offset: 0, limit: 100, totalCount, data },
      });
    }
    if (lab) {
      return route.fulfill({
        status: this.accessStatus,
        json: this.labFields(lab),
      });
    }
    this.unexpected.push(`${request.method()} ${request.url()}`);
    return route.abort();
  }

  private start(route: Route) {
    this.startRequests.push(route.request().postDataJSON());
    if (typeof this.startAnswer === 'number') {
      return route.fulfill({
        status: this.startAnswer,
        json: { message: this.startMessage },
      });
    }
    const names = this.list.map(({ name }) => name);
    return route.fulfill({
      json: {
        rangeId,
        deployedScenarios: this.startAnswer === 'ready' ? names : [],
        scheduledScenarios: this.startAnswer === 'scheduled' ? names : [],
      },
    });
  }

  private answerQuery(route: Route) {
    const found = this.find(queries, route.request().postDataJSON());
    if (!found) return route.abort();
    const { field, lab } = found;
    if ([...this.failing].some((part) => part === field)) {
      return route.fulfill({ status: 500, json: {} });
    }
    const ofKind = (kind: Machine['kind']) =>
      lab.machines
        .filter((entry) => entry.kind === kind)
        .map(this.machineFields);
    if (field === 'rangeConsoles') {
      const rangeConsoles = lab.machines.flatMap(
        (machine) =>
          machine.consoles?.map(({ name, protocol }) => ({
            ...this.consoleFields(machine),
            uuid: name,
            name,
            protocol,
            details: { connectionId: name, connectionType: 'c' },
          })) ?? [this.consoleFields(machine)],
      );
      return route.fulfill({ json: { data: { rangeConsoles } } });
    }
    if (field === 'rangeVMs') {
      const rangeVMs = ofKind('machine');
      return route.fulfill({ json: { data: { rangeVMs } } });
    }
    if (field === 'rangeContainers') {
      const rangeContainers = ofKind('container');
      return route.fulfill({ json: { data: { rangeContainers } } });
    }
    return route.fulfill({ json: { data: { scenario: this.labFields(lab) } } });
  }

  private labFields({ name, status, message }: Lab) {
    return { uuid: name, name, status, message };
  }

  private machineFields({ name, kind, state, message }: Machine) {
    const fields = { uuid: name, name };
    return kind === 'machine'
      ? { ...fields, kubevirtVmStatus: state, kubevirtVmMessage: message }
      : { ...fields, status: state, message };
  }

  private consoleFields({
    name,
    kind,
    protocol,
    status,
    consoleMessage,
    canResize,
  }: Machine) {
    return {
      uuid: name,
      name,
      [kind === 'machine' ? 'rangeVM' : 'rangeContainer']: name,
      url: 'https://consoles.example.com:8443/',
      protocol,
      status,
      message: consoleMessage,
      details: { connectionId: name, connectionType: 'c' },
      parameters: { resizeMethod: canResize ? 'display-update' : null },
    };
  }
}
