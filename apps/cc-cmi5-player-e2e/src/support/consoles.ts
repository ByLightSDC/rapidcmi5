import type { BrowserContext, WebSocketRoute } from '@playwright/test';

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
  /** Where the mouse button went down in the picture. */
  readonly clicks: [x: number, y: number][] = [];
  /** A machine that can resize gets the size that the player asks for. */
  size = { width: 1000, height: 750 };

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
    this.socket.send(write('', 'connection'));
    this.draw();
  }

  private draw() {
    const { width, height } = this.size;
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
        if (isDown && !wasDown) {
          this.clicks.push([Number(values[0]), Number(values[1])]);
        }
      }
      if (name === 'size') {
        this.size = { width: Number(values[0]), height: Number(values[1]) };
        this.draw();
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
  refuseLogins = false;
  refuseConnections = false;
  private readonly heldLogins: (() => Promise<void>)[] = [];

  /** Answers the logins that were left waiting. */
  async answerHeldLogins() {
    await Promise.all(this.heldLogins.splice(0).map((answer) => answer()));
  }

  async serve(context: BrowserContext) {
    const address = 'consoles.example.com:8443';
    await context.route(`https://${address}/api/tokens`, async (route) => {
      const request = route.request();
      const isAccount =
        request.postData() === 'username=learner&password=made-up-login';
      const isSignOn = request.headers().authorization?.startsWith('header.');
      // The guard in test.ts stops and reports a request that is handed on.
      if (request.method() !== 'POST' || isAccount === !!isSignOn) {
        return route.fallback();
      }
      this.logins.push(isAccount ? 'account' : 'sign-on');
      const answer = () =>
        this.refuseLogins
          ? route.fulfill({ status: 403, json: {} })
          : route.fulfill({ json: { authToken: 'made-up-login' } });
      if (this.holdLogins) this.heldLogins.push(answer);
      else await answer();
    });
    await context.routeWebSocket(
      (url) =>
        url.host === address &&
        url.pathname === '/websocket-tunnel' &&
        url.searchParams.get('token') === 'made-up-login',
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
