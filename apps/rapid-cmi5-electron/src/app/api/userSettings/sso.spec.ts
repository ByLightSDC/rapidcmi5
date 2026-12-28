import { EventEmitter } from 'events';
import { SignInColours, SignInPalette } from './loginPortal';
import { loginSSORedirect } from './sso';

interface FakeWindow extends EventEmitter {
  options: { backgroundColor?: string };
  loadURL: jest.Mock;
}

interface FakeElectron {
  BrowserWindow: { onOpen?: (window: FakeWindow) => void };
  nativeTheme: { shouldUseDarkColors: boolean };
}

jest.mock('electron', () => {
  const { EventEmitter: Emitter } =
    jest.requireActual<typeof import('events')>('events');
  class BrowserWindow extends Emitter {
    // Called once for the next window, then cleared.
    static onOpen: ((window: BrowserWindow) => void) | undefined;
    readonly webContents = Object.assign(new Emitter(), {
      loadURL: jest.fn(),
    });
    readonly loadURL = jest.fn();
    readonly setTitle = jest.fn();
    readonly close = jest.fn();

    constructor(readonly options: { backgroundColor?: string }) {
      super();
      const onOpen = BrowserWindow.onOpen;
      BrowserWindow.onOpen = undefined;
      onOpen?.(this);
    }
  }
  return {
    BrowserWindow,
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: {},
  };
});

// The index of this package also loads modules that Jest cannot read here.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual(
    '../../../../../../packages/common/src/lib/utils/accountSettings',
  ),
  ...jest.requireActual(
    '../../../../../../packages/common/src/lib/utils/serverAddress',
  ),
}));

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
  const opened = new Promise<FakeWindow>((resolve) => {
    electron.BrowserWindow.onOpen = resolve;
  });
  const result = loginSSORedirect(colours);
  // The window opens after the identity provider has been discovered. A sign-in
  // that settles first ends the wait with its own outcome.
  const settledFirst = result.then(() => {
    throw new Error('Sign-in settled before its window opened.');
  });
  const window = await Promise.race([opened, settledFirst]);
  return { window, result };
}

describe('the sign-in window', () => {
  for (const [mode, dark] of [
    ['light', false],
    ['dark', true],
  ] as const) {
    test(`opens with the ${mode} background when the device asks for ${mode}`, async () => {
      electron.nativeTheme.shouldUseDarkColors = dark;
      const { window, result } = await openSignInWindow();

      expect(window.options.backgroundColor).toBe(colours[mode].background);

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
    });
  }
});
