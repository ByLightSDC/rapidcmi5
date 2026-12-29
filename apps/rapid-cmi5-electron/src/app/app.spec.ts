import { app, BrowserWindow, dialog, session, shell } from 'electron';
import App from './app';

// The real file reads a version that only the build defines.
jest.mock('../environments/environment', () => ({ environment: {} }));
jest.mock('electron', () => {
  const { EventEmitter } =
    jest.requireActual<typeof import('events')>('events');
  return {
    app: Object.assign(new EventEmitter(), {
      setName: jest.fn(),
      isReady: () => false,
    }),
    dialog: { showMessageBox: jest.fn() },
    shell: { openExternal: jest.fn() },
    screen: { getPrimaryDisplay: () => ({ workAreaSize: {} }) },
    ipcMain: { on: jest.fn() },
    session: {
      defaultSession: {
        webRequest: {
          onHeadersReceived: jest.fn(),
          onBeforeRequest: jest.fn(),
        },
        setPermissionRequestHandler: jest.fn(),
      },
    },
    BrowserWindow: class extends EventEmitter {
      webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler: jest.fn(),
        getURL: () => 'http://localhost:4200/',
      });
      setMenu = jest.fn();
      center = jest.fn();
      loadURL = jest.fn();
    },
  };
});

const showMessageBox = jest.mocked(dialog.showMessageBox);
const openExternal = jest.mocked(shell.openExternal);

beforeAll(() => {
  App.main(app, BrowserWindow);
  app.emit('ready');
});

/** Closes the editor's window and opens a new one, as macOS does from the dock. */
function openNewWindow() {
  App.mainWindow.emit('closed');
  app.emit('activate');
}

beforeEach(() => {
  showMessageBox.mockReset();
  openExternal.mockReset();
  openNewWindow();
});

type Handler = NonNullable<
  Parameters<typeof session.defaultSession.setPermissionRequestHandler>[0]
>;

/** Asks the app as Electron does for a page. */
function isAllowed(
  page: Electron.WebContents,
  permission: Parameters<Handler>[1],
  externalURL?: string,
) {
  const [handler] = jest.mocked(
    session.defaultSession.setPermissionRequestHandler,
  ).mock.calls[0];
  const answer = jest.fn();
  handler?.(page, permission, answer, {
    isMainFrame: false,
    requestingUrl: 'https://example.com/',
    externalURL,
  });
  return answer.mock.calls;
}

describe('client certificate selection', () => {
  function requestCertificate(page: Electron.WebContents | null) {
    const event = new Event('select-client-certificate', { cancelable: true });
    const choices: (Electron.Certificate | undefined)[] = [];
    app.emit(
      event.type,
      event,
      page,
      'https://example.com',
      [],
      (certificate?: Electron.Certificate) => choices.push(certificate),
    );
    return { useDefault: !event.defaultPrevented, choices };
  }

  test('a background request continues without a certificate', () => {
    expect(requestCertificate(null)).toEqual({
      useDefault: false,
      choices: [undefined],
    });
  });

  test('a window keeps its own certificate selection', () => {
    expect(requestCertificate(App.mainWindow.webContents)).toEqual({
      useDefault: true,
      choices: [],
    });
  });
});

describe('a page that starts another program', () => {
  const mail = 'mailto:author@example.com';

  for (const address of [
    mail,
    'mailto:',
    'mailto:?',
    'https://example.com/guide',
  ])
    test(`can do so for ${address} in the editor`, () => {
      const { webContents } = App.mainWindow;
      expect(isAllowed(webContents, 'openExternal', address)).toEqual([[true]]);
    });

  for (const address of [
    'tel:1234',
    'x-lesson:start',
    'file:///lesson',
    'mailto://example.com/a',
    undefined,
  ])
    test(`cannot do so for ${address} in the editor`, () => {
      const { webContents } = App.mainWindow;
      expect(isAllowed(webContents, 'openExternal', address)).toEqual([
        [false],
      ]);
    });

  test('follows the same rule in a new editor window', () => {
    const { webContents: closed } = App.mainWindow;
    openNewWindow();
    const { webContents } = App.mainWindow;

    expect(webContents).not.toBe(closed);
    expect(isAllowed(webContents, 'openExternal', 'tel:1234')).toEqual([
      [false],
    ]);
  });

  test('can do so for any address in the window of a sign-in', () => {
    const { webContents } = new BrowserWindow();
    expect(isAllowed(webContents, 'openExternal', 'x-card:read')).toEqual([
      [true],
    ]);
  });
});

for (const permission of [
  'fullscreen',
  'media',
  'notifications',
  'geolocation',
] as const)
  test(`the editor and its slides can use ${permission}`, () => {
    const { webContents } = App.mainWindow;
    expect(isAllowed(webContents, permission)).toEqual([[true]]);
  });

describe('a link that does not open', () => {
  /** Opens a link in a new window, as a page in the editor does. */
  function openLink(url: string) {
    const [open] = jest.mocked(App.mainWindow.webContents.setWindowOpenHandler)
      .mock.calls[0];
    return open({
      url,
      frameName: '',
      features: '',
      disposition: 'foreground-tab',
      referrer: { url: '', policy: 'default' },
    });
  }
  /** Lets the answer of a message or a program arrive. */
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const answered = { response: 0, checkboxChecked: false };

  test('is explained once until the author has answered', async () => {
    const close: ((answer: typeof answered) => void)[] = [];
    showMessageBox.mockImplementation(
      () => new Promise((resolve) => close.push(resolve)),
    );
    for (const link of ['tel:1', 'tel:2', 'tel:3']) openLink(link);

    expect(showMessageBox.mock.calls).toEqual([
      [
        App.mainWindow,
        {
          type: 'error',
          message: 'Could not open the link',
          detail: 'This kind of link cannot be opened.',
        },
      ],
    ]);

    close[0](answered);
    await settle();
    openLink('tel:4');
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });

  test('is explained once in a new window, also when the last one is answered late', async () => {
    const close: ((answer: typeof answered) => void)[] = [];
    showMessageBox.mockImplementation(
      () => new Promise((resolve) => close.push(resolve)),
    );
    openLink('tel:1');
    openNewWindow();
    openLink('tel:2');
    expect(showMessageBox).toHaveBeenCalledTimes(2);

    close[0](answered);
    await settle();
    openLink('tel:3');
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });

  test('is not explained in a new window when the last one asked for it', async () => {
    openExternal.mockRejectedValue(new Error('No browser'));
    openLink('https://example.com/guide');
    openNewWindow();
    await settle();

    expect(showMessageBox).not.toHaveBeenCalled();
  });

  test('is explained again after a message that could not be shown', async () => {
    const report = jest.spyOn(console, 'error').mockReturnValue();
    const problem = new Error('No window');
    showMessageBox.mockRejectedValueOnce(problem);
    openLink('tel:1');
    await settle();
    expect(report).toHaveBeenCalledWith(expect.any(String), problem);
    report.mockRestore();

    showMessageBox.mockResolvedValue(answered);
    openLink('tel:2');
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });

  test('names the browser and the mail program when they do not start', async () => {
    openExternal.mockRejectedValue(new Error('No browser'));
    showMessageBox.mockResolvedValue(answered);
    openLink('https://example.com/guide');
    await settle();

    expect(showMessageBox).toHaveBeenCalledWith(
      App.mainWindow,
      expect.objectContaining({
        detail: 'Check your default browser or mail program.',
      }),
    );
  });
});
