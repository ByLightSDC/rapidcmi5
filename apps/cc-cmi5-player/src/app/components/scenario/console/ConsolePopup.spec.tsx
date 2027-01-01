import '@testing-library/jest-dom';
import { createRef, StrictMode, type ReactElement } from 'react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import ConsolePopup, {
  type ConsoleCommands,
  type ConsolePopupProps,
  type ConsoleStatus,
} from './ConsolePopup';
import { ConsoleProvider } from './ConsoleContext';

jest.mock('@rapid-cmi5/keycloak', () => ({
  authIdToken: () => '',
  isSSOEnabled: () => false,
}));
const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('../../testSupport/controls').controls,
  useToaster: () => mockToaster,
  debugLog: jest.fn(),
  debugLogError: jest.fn(),
  debugLogSuccess: jest.fn(),
  ButtonMinorUi: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick: React.MouseEventHandler;
  }) => <button onClick={onClick}>{children}</button>,
}));

let sockets: FakeSocket[] = [];

/** The network end of a console. The library on top of it is the real one. */
class FakeSocket {
  sent: string[] = [];
  closed = false;
  onopen?: () => void;
  onclose?: (event: { code: number; reason?: string }) => void;
  onmessage?: (event: { data: string }) => void;

  constructor() {
    sockets.push(this);
  }

  send(message: string) {
    this.sent.push(message);
  }

  close() {
    this.closed = true;
  }

  /** The server accepts the connection and sends the first picture. */
  answer() {
    act(() => {
      this.onopen?.();
      this.onmessage?.({ data: '0.,1.1;4.sync,1.1;' });
    });
  }

  receive(data: string) {
    act(() => this.onmessage?.({ data }));
  }

  drop(code: number, reason?: string) {
    act(() => this.onclose?.({ code, reason }));
  }

  /** The keys the machine got, such as "65,1" for a press. */
  get keys() {
    return this.sent
      .filter((message) => message.startsWith('3.key,'))
      .map((message) =>
        message.replace(/^3\.key,\d+\.(\d+),1\.(\d);$/, '$1,$2'),
      );
  }
}

type LoginAnswer = {
  ok: boolean;
  status?: number;
  json: () => Promise<unknown>;
};
const granted: LoginAnswer = {
  ok: true,
  json: async () => ({ authToken: 'token' }),
};
/** The forms that reached the console, as they were sent. */
let loginForms: unknown[] = [];
let answerLogin: ((answer?: Promise<LoginAnswer>) => Promise<void>)[] = [];

const popup: ConsolePopupProps = {
  connectionId: 'connection',
  connectionType: 'c',
  connectionUrl: 'https://console.example.com:8443/',
  guacUserName: 'learner',
  guacPassword: 'made-up',
  setCurrentZIndex: () => undefined,
  rangeId: 'range',
  scenarioId: 'scenario',
};

const store = configureStore({ reducer: { au: () => ({}) } });
const theme = createTheme(createTheme(), {
  header: { default: '#222', buttonColor: '#fff' },
});
const withStore = (element: ReactElement) => (
  <Provider store={store}>
    <ThemeProvider theme={theme}>{element}</ThemeProvider>
  </Provider>
);

function framed(status: ConsoleStatus[] = []) {
  const commands = createRef<ConsoleCommands>();
  const onStatus = (one: ConsoleStatus) => status.push(one);
  const element = withStore(
    <ConsolePopup
      {...popup}
      frame={{ width: 640, height: 480, onStatus, commands }}
    />,
  );
  return { element, commands, status };
}

async function login(answer?: Promise<LoginAnswer>) {
  await act(async () => {
    await answerLogin.shift()?.(answer);
  });
}

const display = () => {
  const element = document.querySelector<HTMLElement>('[id^=display-] > div');
  if (!element) throw new Error('There is no picture.');
  return element;
};

beforeEach(() => {
  jest.useFakeTimers();
  mockToaster.mockClear();
  // The test setup replaces it, and the popup finds its own elements with it.
  document.getElementById = Document.prototype.getElementById;
  sockets = [];
  answerLogin = [];
  loginForms = [];
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  Object.defineProperty(window, 'WebSocket', {
    configurable: true,
    value: FakeSocket,
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: (_: string, request?: { body?: unknown }) =>
      new Promise((resolve) => {
        loginForms.push(request?.body);
        answerLogin.push(async (answer) => {
          resolve(answer ?? granted);
          await Promise.resolve();
        });
      }),
  });
  // The test page has no canvas, and no case looks at the picture itself.
  const drawing = new Proxy(
    {},
    { get: () => () => undefined, set: () => true },
  );
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => drawing,
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the login of a console', () => {
  /** Reads a form the way a strict server does. */
  const readForm = () =>
    String(loginForms[0])
      .split('&')
      .map((field) =>
        field
          .split('=')
          .map((part) => decodeURIComponent(part.replaceAll('+', ' '))),
      );

  const open = (guacUserName?: string, guacPassword?: string) =>
    render(
      withStore(
        <ConsolePopup {...popup} {...{ guacUserName, guacPassword }} />,
      ),
    );

  it.each([
    ['joining signs', 'a&b=c', '&password=x&'],
    ['a plus and spaces', 'first+last', ' one + two '],
    ['a percent sign', '100%', '50%off%'],
    ['text that looks encoded', 'a%41b', '%26%2B%25'],
    ['other punctuation', "o'neil@example.com", '#?/\\;:,!$*()[]{}<>|^`~"'],
    ['letters outside English', 'zoë', 'пример-日本-🙂'],
  ])('reaches the console unchanged with %s', (_, userName, code) => {
    open(userName, code);
    expect(readForm()).toEqual([
      ['username', userName],
      ['password', code],
    ]);
  });

  it('sends a plain login as before', () => {
    open('Learner_1.a-b', 'Made-up_2.x');
    expect(loginForms).toEqual(['username=Learner_1.a-b&password=Made-up_2.x']);
  });

  it.each([
    [undefined, 'made-up'],
    ['learner', undefined],
  ])('sends no form without a complete login', (userName, code) => {
    open(userName, code);
    expect(loginForms).toEqual([undefined]);
  });
});

describe('a console in a frame', () => {
  it('opens nothing when the login answers after it is gone', async () => {
    const { element } = framed();
    const { unmount } = render(element);
    unmount();
    await login();
    expect(sockets).toEqual([]);
  });

  it('ends its connection when it goes away within the first second', async () => {
    const { element, status } = framed();
    const { unmount } = render(element);
    await login();
    sockets[0].answer();
    unmount();
    act(() => jest.advanceTimersByTime(10));
    expect(sockets[0].closed).toBe(true);
    // The learner ended it, so it is not reported as lost.
    expect(status).toEqual(['connected']);
  });

  it('does not report a picture that comes after its end', async () => {
    const replaced = framed();
    const { unmount } = render(replaced.element);
    await login();
    unmount();
    sockets[0].answer();
    act(() => jest.advanceTimersByTime(10));
    expect(replaced.status).toEqual([]);
    expect(sockets[0].closed).toBe(true);

    const failed = framed();
    render(failed.element);
    await login();
    sockets[1].receive('0.,1.1;5.error,4.gone,3.519;');
    sockets[1].answer();
    expect(failed.status).toEqual([{ error: 'gone' }]);
  });

  it.each<[string, () => Promise<LoginAnswer>]>([
    [
      'fails on the server',
      async () => ({
        ok: false,
        status: 500,
        json: async () => ({ message: 'made-up' }),
      }),
    ],
    ['has no token', async () => ({ ok: true, json: async () => ({}) })],
    [
      'cannot be read',
      async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError('made-up');
        },
      }),
    ],
    [
      'gets no answer',
      async () => {
        throw new TypeError('made-up');
      },
    ],
  ])('opens nothing and says so when the login %s', async (_case, answer) => {
    const { element, status } = framed();
    render(element);
    await login(answer());
    expect(sockets).toEqual([]);
    expect(status).toEqual([{ error: 'The login did not work.' }]);
    expect(JSON.stringify(jest.mocked(console.log).mock.calls)).not.toContain(
      'made-up',
    );
  });

  it.each([401, 403])('tells a login refused with %s apart', async (code) => {
    const { element, status } = framed();
    render(element);
    const json = async () => ({ message: 'made-up' });
    await login(Promise.resolve({ ok: false, status: code, json }));
    expect(sockets).toEqual([]);
    expect(status).toEqual([
      { error: 'The login did not work.', isRefused: true },
    ]);
    expect(JSON.stringify(jest.mocked(console.log).mock.calls)).not.toContain(
      'made-up',
    );
  });

  it('keeps one connection when development mounts it twice', async () => {
    const { element } = framed();
    render(<StrictMode>{element}</StrictMode>);
    await login();
    sockets[0].answer();
    act(() => jest.advanceTimersByTime(1500));
    expect(sockets).toHaveLength(1);
    expect(sockets[0].closed).toBe(false);
  });

  it('tells a normal end from an error, and tells each once', async () => {
    const ended = framed();
    render(ended.element);
    await login();
    sockets[0].answer();
    sockets[0].drop(1000);
    expect(ended.status).toEqual(['connected', 'ended']);

    const failed = framed();
    render(failed.element);
    await login();
    sockets[1].answer();
    sockets[1].receive('5.error,4.gone,3.519;');
    expect(failed.status).toEqual(['connected', { error: 'gone' }]);
  });

  it('lets go of a held key when the focus leaves and when it goes away', async () => {
    const { element, commands } = framed();
    const { unmount } = render(element);
    await login();
    const [socket] = sockets;
    socket.answer();
    act(() => commands.current?.focus());
    expect(display()).toHaveFocus();
    const shift = { key: 'Shift', keyCode: 16, location: 1 };
    fireEvent.keyDown(display(), shift);
    act(() => display().blur());
    expect(socket.keys).toEqual(['65505,1', '65505,0']);
    act(() => commands.current?.focus());
    fireEvent.keyDown(display(), shift);
    unmount();
    expect(socket.keys.slice(2)).toEqual(['65505,1', '65505,0']);
  });

  it('leaves the focus where it is and draws no controls', async () => {
    const { element } = framed();
    render(
      <>
        <button>Lesson</button>
        {element}
      </>,
    );
    screen.getByText('Lesson').focus();
    await login();
    sockets[0].answer();
    expect(screen.getByText('Lesson')).toHaveFocus();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByTestId('scenario-console-popup')).toHaveAttribute(
      'data-connected',
      'true',
    );
  });
});

describe('a console without a frame', () => {
  it('still connects when the login answers after it is gone', async () => {
    const { unmount } = render(
      withStore(<ConsolePopup {...popup} windowNumber={7} />),
    );
    // Its place on the page is needed for the connection that follows.
    const place = document.createElement('div');
    place.id = 'display-7';
    unmount();
    document.body.append(place);
    await login();
    place.remove();
    expect(sockets).toHaveLength(1);
  });

  it('takes the focus and draws its own controls', async () => {
    render(
      withStore(
        <ConsoleProvider>
          <ConsolePopup {...popup} />
        </ConsoleProvider>,
      ),
    );
    expect(screen.getByLabelText('Close')).toBeInTheDocument();
    expect(screen.getByLabelText('Fullscreen Toggle')).toBeInTheDocument();
    await login();
    sockets[0].answer();
    expect(display()).toHaveFocus();
  });
});

describe('the size of the console picture', () => {
  const sizes = () =>
    sockets[0].sent.filter((line) => line.startsWith('4.size,'));
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  it.each(['ssh', 'Telnet', 'KUBERNETES'])(
    'requests the settled %s size once without a resize setting',
    async (protocol) => {
      const commands = createRef<ConsoleCommands>();
      const view = (width: number) =>
        withStore(
          <ConsolePopup
            {...popup}
            protocol={protocol}
            frame={{ width, height: 480.5, commands, onStatus: jest.fn() }}
          />,
        );
      const { rerender } = render(view(640));
      await login();
      sockets[0].answer();
      wait(70);
      rerender(view(730));
      wait(70);
      rerender(view(0));
      wait(200);
      expect(sizes()).toEqual([]);
      rerender(view(801.75));
      wait(6000);
      expect(sizes()).toEqual(['4.size,3.801,3.480;']);
    },
  );

  it.each(['RDP', 'VNC', 'Hypervisor'])(
    'keeps %s fixed without a resize setting',
    async (protocol) => {
      render(
        withStore(
          <ConsolePopup
            {...popup}
            protocol={protocol}
            frame={{
              width: 640,
              height: 480,
              commands: createRef(),
              onStatus: jest.fn(),
            }}
          />,
        ),
      );
      await login();
      sockets[0].answer();
      wait(1500);
      expect(sizes()).toEqual([]);
    },
  );
});

describe('the toolbar of a console without a frame', () => {
  const open = async (protocol?: string) => {
    render(
      withStore(
        <ConsoleProvider>
          <ConsolePopup {...popup} protocol={protocol} />
        </ConsoleProvider>,
      ),
    );
    await login();
  };
  const paste = () => screen.getByRole('button', { name: 'Paste' });
  const clipboard = (readText: () => Promise<string>) =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText },
    });
  const pasted = () =>
    sockets[0].sent.filter((line) => /^\d\.(clipboard|blob|end),/.test(line));

  it.each(['RDP', 'rdp'])(
    'sends the clipboard to a %s machine and goes back to it',
    async (protocol) => {
      clipboard(async () => 'hello');
      await open(protocol);
      sockets[0].answer();
      act(() => paste().focus());
      await act(async () => {
        fireEvent.click(paste());
      });
      expect(pasted()).toEqual([
        '9.clipboard,1.0,10.text/plain;',
        '4.blob,1.0,8.aGVsbG8=;',
        '3.end,1.0;',
      ]);
      expect(display()).toHaveFocus();
    },
  );

  it('does not paste into a connection that is lost', async () => {
    let read: (text: string) => void = () => undefined;
    clipboard(() => new Promise((resolve) => (read = resolve)));
    await open('RDP');
    expect(paste()).toBeDisabled();
    sockets[0].answer();
    fireEvent.click(paste());
    sockets[0].drop(1006);
    await act(async () => read('hello'));
    expect(pasted()).toEqual([]);
    expect(mockToaster.mock.calls).toEqual([
      [
        {
          message: 'Local clipboard could NOT be copied to remote clipboard',
          severity: 'error',
        },
      ],
    ]);
    expect(paste()).toBeDisabled();
  });

  it.each(['vnc', undefined])('has no Paste for %s', async (protocol) => {
    await open(protocol);
    expect(screen.getByLabelText('Ctrl-Alt-Del')).toBeInTheDocument();
    expect(screen.queryAllByLabelText('Paste')).toHaveLength(0);
  });
});
