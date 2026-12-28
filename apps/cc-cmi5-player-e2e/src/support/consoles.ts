import type { BrowserContext, WebSocketRoute } from '@playwright/test';

const pictureSize = { width: 1000, height: 750 };

function write(...parts: (string | number)[]) {
  return `${parts.map((part) => `${String(part).length}.${part}`).join(',')};`;
}

function read(text: string) {
  return text
    .split(';')
    .filter(Boolean)
    .map((line) =>
      line.split(',').map((part) => part.slice(part.indexOf('.') + 1)),
    );
}

/** One connection of a console window to a machine. */
class Connection {
  readonly machine: string;
  isOpen = true;
  readonly keys: [key: number, isDown: boolean][] = [];
  /** Each change of the mouse button, true when it goes down. */
  readonly buttons: boolean[] = [];

  /** The picture is one rectangle, and its shade tells the connections apart. */
  constructor(
    private readonly socket: WebSocketRoute,
    readonly shade: number,
  ) {
    this.machine = new URL(socket.url()).searchParams.get('GUAC_ID') ?? '';
    socket.onMessage((text) => this.receive(String(text)));
    socket.onClose(() => {
      this.isOpen = false;
    });
  }

  /** Shows the picture. The player counts as connected from here on. */
  start() {
    const { width, height } = pictureSize;
    this.socket.send(write('', 'connection'));
    this.socket.send(
      write('size', 0, width, height) +
        write('rect', 0, 0, 0, width, height) +
        write('cfill', 14, 0, this.shade, this.shade, this.shade, 255) +
        write('sync', 1),
    );
  }

  /** Ends the connection with an error. */
  async lose() {
    this.isOpen = false;
    await this.socket.close({ code: 1011 });
  }

  /** Ends the connection normally. */
  async end() {
    this.isOpen = false;
    await this.socket.close({ code: 1000 });
  }

  private receive(text: string) {
    for (const [name, ...values] of read(text)) {
      if (name === '') this.socket.send(write('', ...values));
      if (name === 'key') {
        this.keys.push([Number(values[0]), values[1] === '1']);
      }
      if (name === 'mouse') {
        const isDown = Number(values[2]) > 0;
        const wasDown = this.buttons.at(-1) ?? false;
        if (isDown !== wasDown) this.buttons.push(isDown);
      }
    }
  }
}

/** The made-up server behind the console windows. */
export class Consoles {
  /** What each login used. */
  readonly logins: ('account' | 'sign-on')[] = [];
  /** Every connection since the start, also the closed ones. */
  readonly connections: Connection[] = [];
  /** True leaves each login without an answer. */
  holdLogins = false;
  refuseConnections = false;

  async serve(context: BrowserContext) {
    const address = 'consoles.example.com:8443';
    await context.route(`https://${address}/api/tokens`, async (route) => {
      const request = route.request();
      const isAccount =
        request.postData() === 'username=learner&password=made-up';
      const isSignOn = request.headers().authorization?.startsWith('header.');
      // The guard in test.ts stops and reports a request that is handed on.
      if (request.method() !== 'POST' || isAccount === !!isSignOn) {
        return route.fallback();
      }
      this.logins.push(isAccount ? 'account' : 'sign-on');
      if (this.holdLogins) return;
      await route.fulfill({ json: { authToken: 'made-up' } });
    });
    await context.routeWebSocket(
      (url) =>
        url.host === address &&
        url.pathname === '/websocket-tunnel' &&
        url.searchParams.get('token') === 'made-up',
      async (socket) => {
        const shade = 40 * (this.connections.length + 1);
        const connection = new Connection(socket, shade);
        this.connections.push(connection);
        if (this.refuseConnections) await connection.lose();
        else connection.start();
      },
    );
  }
}
