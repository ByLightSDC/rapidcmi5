import type { BrowserContext, Route } from '@playwright/test';

const eventType = 'https://rangeos/extensions/scenarioEvent/eventType';
const eventData = 'https://rangeos/extensions/scenarioEvent/eventData';

interface Statement {
  id: string;
  verb?: { id: string };
  result?: {
    extensions?: {
      [eventType]?: string;
      [eventData]?: { connectionId?: string };
    };
  };
}

/** A made-up LMS that keeps what the player sends. */
export class Lms {
  /** All that it was asked, in order, such as "POST /lrs/activities/state progress". */
  readonly requests: string[] = [];
  /** What the learner did in a lab, and with which console. */
  readonly labEvents: { type: string; console?: string }[] = [];
  readonly statements: Statement[] = [];
  readonly states = new Map<string, string>();
  /** Answers every write with an error and keeps nothing of it. */
  refusesWrites = false;
  moveOn = 'CompletedOrPassed';
  returnURL?: string;

  constructor(private readonly unexpected: string[]) {}

  /** The query with which an LMS opens a lesson. */
  readonly launch = new URLSearchParams({
    endpoint: 'https://lms.example.com/lrs/',
    fetch: 'https://lms.example.com/fetch',
    actor: JSON.stringify({
      objectType: 'Agent',
      account: { homePage: 'https://example.com', name: 'learner' },
    }),
    registration: '11111111-2222-4333-8444-555555555555',
    activityId: 'https://example.com/course/lesson',
  });

  async serve(context: BrowserContext) {
    await context.route('https://lms.example.com/**', (route) =>
      this.answer(route),
    );
  }

  private answer(route: Route) {
    const request = route.request();
    const isRead = request.method() === 'GET';
    const url = new URL(request.url());
    const id = url.searchParams.get('stateId') ?? '';
    this.requests.push(`${request.method()} ${url.pathname} ${id}`);
    if (this.refusesWrites && !isRead) return route.fulfill({ status: 500 });
    switch (url.pathname) {
      case '/fetch':
        return route.fulfill({ json: { 'auth-token': 'made-up' } });
      case '/lrs/agents/profile':
        return route.fulfill({ json: {} });
      case '/lrs/statements':
        return isRead
          ? route.fulfill({ json: { statements: [] } })
          : this.keepStatements(route);
      case '/lrs/activities/state':
        return isRead ? this.readState(route, id) : this.keepState(route, id);
      default:
        this.unexpected.push(`${request.method()} ${request.url()}`);
        return route.abort();
    }
  }

  private keepStatements(route: Route) {
    const sent: Statement[] = [route.request().postDataJSON()].flat();
    this.statements.push(...sent);
    for (const { verb, result } of sent) {
      if (verb?.id !== 'https://rangeos/verbs/scenarioEvent') continue;
      const type = result?.extensions?.[eventType];
      const console = result?.extensions?.[eventData]?.connectionId;
      if (type) this.labEvents.push({ type, console });
    }
    return route.fulfill({ json: sent.map(({ id }) => id) });
  }

  private readState(route: Route, id: string) {
    if (id === 'LMS.LaunchData') {
      return route.fulfill({
        json: {
          contextTemplate: {
            extensions: {
              'https://w3id.org/xapi/cmi5/context/extensions/sessionid':
                'session-1',
            },
          },
          launchMode: 'Normal',
          launchMethod: 'AnyWindow',
          moveOn: this.moveOn,
          returnURL: this.returnURL,
        },
      });
    }
    const body = this.states.get(id);
    return body === undefined
      ? route.fulfill({ status: 404 })
      : route.fulfill({
          body,
          contentType: 'application/json',
          // The player changes a saved state only when it knows its tag.
          headers: { etag: '"saved"', 'access-control-expose-headers': 'ETag' },
        });
  }

  private keepState(route: Route, id: string) {
    this.states.set(id, route.request().postData() ?? '');
    return route.fulfill({ status: 204 });
  }
}
