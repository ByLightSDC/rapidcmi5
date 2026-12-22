import { EventEmitter } from 'events';
import { SignInColours, SignInPalette } from './loginPortal';
import { loginSSORedirect } from './sso';

interface FakeWindow extends EventEmitter {
  options: { backgroundColor?: string };
  loadURL: jest.Mock;
}

interface FakeElectron {
  BrowserWindow: { opened: FakeWindow[] };
  nativeTheme: { shouldUseDarkColors: boolean };
}

jest.mock('electron', () => {
  const { EventEmitter: Emitter } = jest.requireActual('events');
  class BrowserWindow extends Emitter {
    static opened: BrowserWindow[] = [];
    readonly webContents = Object.assign(new Emitter(), {
      loadURL: jest.fn(),
    });
    readonly loadURL = jest.fn();
    readonly setTitle = jest.fn();
    readonly close = jest.fn();

    constructor(readonly options: { backgroundColor?: string }) {
      super();
      BrowserWindow.opened.push(this);
    }
  }
  return {
    BrowserWindow,
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: {},
  };
});

const electron = jest.requireMock<FakeElectron>('electron');

jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({
    get: (key: string) =>
      key === 'ssoConfig'
        ? {
            keycloakUrl: 'https://sign-in.example.test/',
            keycloakRealm: 'realm',
            keycloakClientId: 'client',
            redirectUrl: 'https://app.example.test/callback',
          }
        : null,
    delete: jest.fn(),
  })),
);

jest.mock('openid-client', () => ({
  discovery: jest.fn(async () => ({})),
  randomPKCECodeVerifier: () => 'verifier',
  calculatePKCECodeChallenge: async () => 'challenge',
  randomState: () => 'state',
  buildAuthorizationUrl: () =>
    new URL('https://sign-in.example.test/realms/realm/auth'),
}));

function palette(background: string): SignInPalette {
  return {
    background,
    heading: '#000002',
    text: '#000003',
    muted: '#000004',
    badge: '#000005',
    spinner: '#000006',
    spinnerTrack: '#000007',
    shadow: 'none',
  };
}

const colours: SignInColours = {
  light: palette('#FAFAFA'),
  dark: palette('#0A0A0A'),
};

async function openSignInWindow(): Promise<{
  window: FakeWindow;
  result: Promise<unknown>;
}> {
  const opened = electron.BrowserWindow.opened;
  const before = opened.length;
  const result = loginSSORedirect(colours);
  // The window opens after the identity provider has been discovered.
  while (opened.length === before) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { window: opened[opened.length - 1], result };
}

describe('the sign-in window', () => {
  it.each([
    [false, colours.light.background],
    [true, colours.dark.background],
  ])(
    'opens with the background of the device appearance (dark: %s)',
    async (dark, background) => {
      electron.nativeTheme.shouldUseDarkColors = dark;
      const { window, result } = await openSignInWindow();

      expect(window.options.backgroundColor).toBe(background);

      const page = decodeURIComponent(
        String(window.loadURL.mock.calls[0][0]).replace(
          'data:text/html;charset=utf-8,',
          '',
        ),
      );
      expect(page).toContain(colours.light.background);
      expect(page).toContain(colours.dark.background);

      window.emit('closed');
      await expect(result).rejects.toThrow('Login cancelled');
    },
  );
});
