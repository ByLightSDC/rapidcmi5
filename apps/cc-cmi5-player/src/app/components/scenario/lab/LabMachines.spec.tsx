import '@testing-library/jest-dom';
import { useContext, type ComponentProps, type ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Topic } from '@rapid-cmi5/range-data-access';
import { ConsoleContext } from '../console/ConsoleContext';
import { LabMachines } from './LabMachines';
import { useReportLoad, type LabLoad } from './labLoads';

jest.mock('@rapid-cmi5/ui', () => {
  const Button = ({
    startIcon: _icon,
    sxProps: _sx,
    ...props
  }: ComponentProps<'button'> & {
    startIcon?: ReactNode;
    sxProps?: object;
  }) => <button {...props} />;
  return {
    ...jest.requireActual('../../testSupport/controls').controls,
    ButtonMinorUi: Button,
  };
});
jest.mock('@rapid-cmi5/range-api-client', () => ({
  DeployedRangeConsoleStatusEnum: { Ready: 'Ready' },
}));
jest.mock('@rapid-cmi5/range-data-access', () => ({
  queryKeyRangeResourceVMs: 'vms',
  queryKeyRangeResourceContainers: 'containers',
  Topic: {
    ResourceVM: 'vm',
    ResourceContainer: 'container',
    ResourceConsole: 'console',
  },
}));
jest.mock('../icons/iconConstants', () => ({ getVmImageIcon: () => null }));

type Props = ComponentProps<typeof LabMachines>;
type Console = ReturnType<Props['consolesOf']>[number];

const retry = jest.fn();
const add = jest.fn();
const close = jest.fn();
const at = (state: LabLoad['state']): LabLoad => ({ state, retry });
const loaded = {
  [Topic.ResourceVM]: at('loaded'),
  [Topic.ResourceContainer]: at('loaded'),
};

const display = (changes: Partial<Console> = {}): Console => ({
  uuid: 'display',
  name: 'Display',
  protocol: 'rdp',
  status: 'Ready',
  url: 'https://console.example.com/',
  details: { connectionId: 'one', connectionType: 'c' },
  ...changes,
});

function Lab({
  consoles = [],
  open = [],
  inSight = [],
  ...props
}: Partial<Props> & {
  consoles?: Console[];
  open?: string[];
  inSight?: string[];
}) {
  const usual = useContext(ConsoleContext);
  return (
    <ConsoleContext.Provider
      value={{
        ...usual,
        addConsoleWindow: add,
        closeConsole: close,
        isConsoleReady: (status) => status === 'Ready',
        consoles: open.map((id) => ({
          id,
          name: id,
          kind: 'machine',
          protocol: 'rdp',
          popup: {} as (typeof usual.consoles)[number]['popup'],
        })),
        inSight: new Set(inSight),
        connected: new Set(open),
      }}
    >
      <LabMachines
        machines={[
          { uuid: 'a', name: 'Workstation', kubevirtVmStatus: 'Running' },
        ]}
        containers={[]}
        consolesOf={(owner) => (owner === 'a' ? consoles : [])}
        loads={loaded}
        {...props}
      />
    </ConsoleContext.Provider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  // The shared setup replaces it, and names are read through it.
  document.getElementById = Document.prototype.getElementById;
});

describe('the lists of a lab', () => {
  it('labels single resources inline and keeps the names of their lists', () => {
    const { rerender } = render(
      <Lab
        containers={[{ uuid: 'b', name: 'Service' }]}
        consolesOf={(owner) => [
          display({ protocol: owner === 'a' ? 'rdp' : 'ssh' }),
        ]}
      />,
    );
    expect(screen.queryByText('Machines')).toBeNull();
    expect(screen.queryByText('Containers')).toBeNull();
    expect(screen.getByRole('list', { name: 'Machines' })).toHaveTextContent(
      'Virtual machine · RDP',
    );
    expect(screen.getByRole('list', { name: 'Containers' })).toHaveTextContent(
      'Container · SSH',
    );
    rerender(
      <Lab
        consoles={[display()]}
        containers={[
          { uuid: 'b', name: 'Service' },
          { uuid: 'c', name: 'Logs' },
        ]}
      />,
    );
    expect(screen.getByText('Machines')).toBeVisible();
    expect(screen.getByText('Containers')).toBeVisible();
    expect(screen.getByText('RDP')).toBeVisible();
    expect(screen.queryByText('Virtual machine · RDP')).toBeNull();
  });

  it('do not say that they are empty before the answer is here', () => {
    const { rerender } = render(<Lab machines={[]} loads={{}} />);
    expect(screen.getByText('Loading machines...')).toBeVisible();
    expect(screen.getByText('Loading containers...')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<Lab machines={[]} />);
    expect(screen.queryByText('Loading machines...')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'There is nothing to open in this lab.',
    );
    expect(screen.queryByText('No Containers Found')).toBeNull();
  });

  it('omits an empty group and waits for both lists before announcing an empty lab', () => {
    const { rerender } = render(<Lab />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Containers')).toBeNull();
    rerender(
      <Lab
        machines={[]}
        loads={{ ...loaded, [Topic.ResourceContainer]: at('loading') }}
      />,
    );
    expect(screen.getByText('Loading containers...')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(
      <Lab
        machines={[]}
        loads={{ ...loaded, [Topic.ResourceContainer]: at('failed') }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load the containers.',
    );
    expect(screen.queryByText(/nothing to open/)).toBeNull();
  });

  it('say when they fail, can be asked for again and keep a live row', () => {
    const loads = {
      [Topic.ResourceVM]: at('failed'),
      [Topic.ResourceContainer]: at('loaded'),
      [Topic.ResourceConsole]: at('failed'),
    };
    render(<Lab loads={loads} />);
    expect(screen.getByText('Could not load the machines.')).toBeVisible();
    expect(screen.getByText('Could not load the consoles.')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Machines' })).toHaveTextContent(
      'Workstation',
    );
    screen
      .getAllByRole('button', { name: 'Try again' })
      .forEach((button) => fireEvent.click(button));
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it('leave out what is being deleted', () => {
    render(<Lab machines={[{ uuid: 'a', name: 'Old', status: 'Deleting' }]} />);
    expect(screen.queryByText('Old')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'There is nothing to open in this lab.',
    );
  });
});

describe('the console button', () => {
  it('opens, shows and closes the console by where it is', () => {
    const consoles = [display()];
    const press = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name }));
    const { rerender } = render(<Lab consoles={consoles} />);
    expect(
      screen.getByRole('button', {
        name: 'Open console Display, RDP, Workstation',
      }),
    ).toHaveClass('MuiButton-outlined');
    press('Open console Display, RDP, Workstation');
    expect(add).toHaveBeenCalledTimes(1);
    rerender(<Lab consoles={consoles} open={['one']} />);
    press('Show console Display, RDP, Workstation');
    expect(add).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();
    rerender(<Lab consoles={consoles} open={['one']} inSight={['one']} />);
    press('Close console Display, RDP, Workstation');
    expect(add).toHaveBeenCalledTimes(2);
    expect(close.mock.calls).toEqual([['one']]);
  });

  it('shows the name and friendly type of each console and marks the one in front', () => {
    render(
      <Lab
        consoles={[
          display({ name: 'Desktop', protocol: 'hypervisor' }),
          display({
            uuid: 'two',
            name: 'Terminal',
            protocol: 'ssh',
            details: { connectionId: 'two', connectionType: 'c' },
          }),
          display({
            uuid: 'three',
            name: '',
            protocol: 'vnc',
            details: { connectionId: 'three', connectionType: 'c' },
          }),
        ]}
        open={['one', 'two']}
        inSight={['two']}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Desktop Hypervisor',
      'Terminal SSH',
      'VNC',
    ]);
    expect(buttons[0]).toHaveAccessibleName(
      'Show console Desktop, Hypervisor, Workstation',
    );
    expect(buttons[0]).not.toHaveAttribute('aria-pressed');
    expect(buttons[1]).toHaveAccessibleName(
      'Close console Terminal, SSH, Workstation',
    );
    expect(buttons[1]).not.toHaveAttribute('aria-pressed');
    expect(
      buttons.map(
        (button) => !!within(button).queryByTestId('console-connected'),
      ),
    ).toEqual([true, true, false]);
    expect(buttons[2]).toHaveAccessibleName('Open console VNC, Workstation');
  });

  it.each([
    [' SSH ', 'ssh', 'SSH'],
    [' hypervisor ', 'HYPERVISOR', 'Hypervisor'],
    [' telnet ', 'Telnet', 'Telnet'],
    [' sErIaL ', 'Serial', 'Serial'],
  ])(
    'uses the type once when the console is named %s',
    (name, protocol, type) => {
      // The service can send a protocol that the client does not list or one in
      // another casing, so the value of the row is set on the console as it is.
      const named = display({ name });
      Reflect.set(named, 'protocol', protocol);
      render(
        <Lab consoles={[named, display({ uuid: 'second', name: 'Other' })]} />,
      );
      const first = screen.getAllByRole('button')[0];
      expect(first.textContent).toBe(type);
      expect(first).toHaveAccessibleName(`Open console ${type}, Workstation`);
    },
  );

  it('keeps a reason with its own unavailable console', () => {
    render(
      <Lab
        consoles={[
          display({ status: 'Error', message: 'Display busy' }),
          display({
            uuid: 'two',
            name: 'Shell',
            protocol: 'ssh',
            status: 'Error',
            message: 'Shell offline',
          }),
        ]}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).toHaveAccessibleDescription(
      'The console is not available.\nDisplay busy',
    );
    expect(buttons[1]).toHaveAccessibleDescription(
      'The console is not available.\nShell offline',
    );
  });

  it('ignores the second click of a double click', () => {
    render(<Lab consoles={[display()]} open={['one']} inSight={['one']} />);
    fireEvent.click(screen.getByRole('button'), { detail: 2 });
    expect(close).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<Console>, string]>([
    [
      'the service says no',
      { status: 'Error', message: 'Made-up reason' },
      'The console is not available.\nMade-up reason',
    ],
    ['the address is missing', { url: '' }, 'The console is not available.'],
    [
      'the connection is missing',
      { details: undefined },
      'The console is not available.',
    ],
  ])('is off with the reason when %s', (_case, changes, reason) => {
    render(<Lab consoles={[display(changes)]} />);
    const button = screen.getByRole('button', { name: /^Open console/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(reason);
  });

  it('shows an open console again when only its connection is known', () => {
    const consoles = [
      display({
        url: '',
        protocol: undefined,
        details: { connectionId: 'one' },
      }),
    ];
    render(<Lab consoles={consoles} open={['one']} />);
    fireEvent.click(screen.getByRole('button', { name: /^Show console/ }));
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0][0]).toBe('one');
  });

  it('can still close a console that cannot be opened again', () => {
    const consoles = [display({ status: 'Stopped' })];
    render(<Lab consoles={consoles} open={['one']} inSight={['one']} />);
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it.each<[string, Partial<Console>, string[]]>([
    ['their protocol', { protocol: 'ssh' }, ['Display RDP', 'Display SSH']],
    ['their name', { name: 'Second' }, ['Display RDP', 'Second RDP']],
  ])('tells two consoles apart by %s', (_case, changes, labels) => {
    render(
      <Lab consoles={[display(), display({ uuid: 'other', ...changes })]} />,
    );
    const row = within(screen.getByRole('listitem'));
    expect(row.getAllByRole('button').map((one) => one.textContent)).toEqual(
      labels,
    );
  });
});

describe('a request of the lab', () => {
  type Query = Parameters<typeof useReportLoad>[1];
  const report = jest.fn();
  const refetch = jest.fn();
  function Asking(query: Omit<Query, 'refetch'>) {
    useReportLoad(Topic.ResourceVM, { ...query, refetch }, report);
    return null;
  }

  it.each<[LabLoad['state'], Omit<Query, 'refetch'>]>([
    ['loading', { isSuccess: false, isError: false, data: undefined }],
    ['failed', { isSuccess: false, isError: true, data: undefined }],
    ['loaded', { isSuccess: true, isError: false, data: [] }],
    // The list that is here stays when a later request for it fails.
    ['loaded', { isSuccess: false, isError: true, data: [] }],
  ])('is told as %s and can be repeated', (state, query) => {
    render(<Asking {...query} />);
    expect(report).toHaveBeenCalledTimes(1);
    const [topic, load] = report.mock.calls[0];
    expect([topic, load.state]).toEqual([Topic.ResourceVM, state]);
    load.retry();
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
