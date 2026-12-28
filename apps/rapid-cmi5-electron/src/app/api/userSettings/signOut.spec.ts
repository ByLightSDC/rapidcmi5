import { EventEmitter } from 'events';
import * as fs from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { SignInColours, SignInPalette } from './loginPortal';

// Only the identity provider and the window are made up. The settings are a
// real file in a folder of their own.

let mockFolder: string;
const settingsFile = () => join(mockFolder, 'config.json');

// The package adds a listener to the process each time it loads, so it loads once.
let mockStoreModule: object | undefined;
jest.mock(
  'electron-store',
  () => (mockStoreModule ??= jest.requireActual<object>('electron-store')),
);

// A full disk or a folder that is read only refuses the new settings file.
let mockCanWrite = true;
jest.mock('fs', () => {
  const actual = jest.requireActual<typeof import('fs')>('fs');
  return {
    ...actual,
    openSync: (...args: Parameters<typeof actual.openSync>) => {
      if (!mockCanWrite && String(args[0]).startsWith(mockFolder)) {
        throw Object.assign(new Error(`EACCES: refused, open '${args[0]}'`), {
          code: 'EACCES',
        });
      }
      return actual.openSync(...args);
    },
  };
});

let signIn: typeof import('./sso').signIn;
let renewSignIn: typeof import('./sso').renewSignIn;
let signOut: typeof import('./sso').signOut;
let store: typeof import('./sso').store;

/** Starts the main process again. Only the settings file is left from before. */
async function startApp() {
  jest.resetModules();
  ({ signIn, renewSignIn, signOut, store } = await import('./sso'));
}

/** Whether the computer has a password store that protects what is kept. */
let mockIsSafe = true;

/** The sign-in pages that nobody has signed in on. */
const mockWindows: (EventEmitter & { webContents: EventEmitter })[] = [];

jest.mock('electron', () => {
  const { EventEmitter: Emitter } =
    jest.requireActual<typeof import('events')>('events');
  class BrowserWindow extends Emitter {
    readonly webContents = Object.assign(new Emitter(), { loadURL: jest.fn() });
    readonly loadURL = jest.fn();
    constructor() {
      super();
      mockWindows.push(this);
    }
    close() {
      this.emit('closed');
    }
  }
  return {
    BrowserWindow,
    app: { getPath: () => mockFolder, getVersion: () => '1.0.0' },
    ipcMain: new Emitter(),
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: {
      isEncryptionAvailable: () => mockIsSafe,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptString: (text: string) => Buffer.from(text),
      decryptString: (bytes: Buffer) => bytes.toString(),
    },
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

const mockRenew = jest.fn();
const mockExchange = jest.fn();
const mockRevoke = jest.fn();

jest.mock('openid-client', () => ({
  discovery: async () => ({}),
  refreshTokenGrant: (_config: object, token: string) => mockRenew(token),
  authorizationCodeGrant: () => mockExchange(),
  tokenRevocation: (_config: object, token: string) => mockRevoke(token),
  randomPKCECodeVerifier: () => 'verifier',
  calculatePKCECodeChallenge: async () => 'challenge',
  randomState: () => 'state',
  buildAuthorizationUrl: () => new URL('https://sign-in.example.com/auth'),
}));

const palette: SignInPalette = {
  background: '#000001',
  heading: '#000002',
  text: '#000003',
  muted: '#000004',
  badge: '#000005',
  spinner: '#000006',
  spinnerTrack: '#000007',
  shadow: 'none',
};
const colours: SignInColours = { light: palette, dark: palette };

/** An answer of the identity provider that waits for the case. */
function held<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const tokensOf = (person: string) => ({
  access_token: `${person} access`,
  refresh_token: `${person} refresh`,
});

/** Is called when the next start may sign the person in again. */
const notKept = jest.fn();

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Signs the person in on the page that opened last. */
function completePage(person: string, tokens: object = tokensOf(person)) {
  const page = mockWindows.pop();
  if (!page) throw new Error('No sign-in page is open.');
  mockExchange.mockResolvedValueOnce(tokens);
  page.webContents.emit(
    'will-redirect',
    { preventDefault: () => undefined },
    `${ssoConfig.redirectUrl}?code=made-up`,
  );
}

/** Chooses Login, signs the person in on the page and keeps the refresh token. */
async function signInAs(person: string) {
  const chosen = signIn(false, colours);
  await settle();
  completePage(person);
  await expect(chosen).resolves.toEqual(tokensOf(person));
}

const storedToken = () => {
  const stored = store.get('refreshToken');
  return stored ? Buffer.from(stored, 'base64').toString() : undefined;
};

const ssoConfig = {
  keycloakUrl: 'https://sign-in.example.com/',
  keycloakRealm: 'realm',
  keycloakClientId: 'client',
  redirectUrl: 'https://app.example.com/callback',
};

const notKeptReport = 'The sign-out could not be kept:';
const serviceReport = 'SSO logout failed:';
const signInReport = 'The sign-in could not be stored:';

/** Collects what a sign-in or a sign-out reports, and lets the other reports through. */
function collectErrors() {
  const report = console.error;
  const reported: unknown[][] = [];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    if ([notKeptReport, serviceReport, signInReport].includes(args[0]))
      reported.push(args);
    else report(...args);
  });
  return reported;
}

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(mockFolder, { recursive: true });
});

beforeEach(async () => {
  jest.resetAllMocks();
  mockWindows.length = 0;
  mockCanWrite = true;
  mockIsSafe = true;
  mockFolder = fs.mkdtempSync(join(tmpdir(), 'sign-out-'));
  fs.writeFileSync(settingsFile(), JSON.stringify({ ssoConfig }));
  await startApp();
});

it('forgets the sign-in before the service has ended the session', async () => {
  await signInAs('ann');
  const revocation = held<void>();
  mockRevoke.mockReturnValue(revocation.promise);

  const signedOut = signOut(notKept);
  expect(storedToken()).toBeUndefined();

  // The next person signs in while the service still ends the last session.
  await signInAs('ben');
  revocation.resolve();
  await signedOut;
  expect(mockRevoke).toHaveBeenCalledWith('ann refresh');
  expect(storedToken()).toBe('ben refresh');
});

it('signs out here when the service cannot end the session', async () => {
  await signInAs('ann');
  // An answer of the service can quote what it was asked.
  const failure = new TypeError('Refused: ann refresh');
  mockRevoke.mockRejectedValue(Object.assign(failure, { code: 'REFUSED' }));
  const reported = collectErrors();

  await signOut(notKept);

  expect(storedToken()).toBeUndefined();
  expect(reported).toEqual([[serviceReport, 'TypeError REFUSED']]);
});

it('stays signed out for a window that opens until Login is chosen', async () => {
  await signInAs('ann');
  const revocation = held<void>();
  mockRevoke.mockReturnValue(revocation.promise);
  const signedOut = signOut(notKept);

  // A new window asks for the sign-in when it starts.
  const atStart = signIn(true, colours);
  await settle();
  expect(mockWindows).toHaveLength(0);
  await expect(atStart).resolves.toBeNull();

  revocation.resolve();
  await signedOut;
  await expect(signIn(true, colours)).resolves.toBeNull();
  expect(storedToken()).toBeUndefined();

  await signInAs('ben');
  mockRenew.mockResolvedValueOnce(tokensOf('ben'));
  await expect(signIn(true, colours)).resolves.toEqual(tokensOf('ben'));
});

it('stays signed out when the chosen sign-in is cancelled', async () => {
  await signOut(notKept);
  const chosen = signIn(false, colours);
  await settle();
  const outcome = expect(chosen).resolves.toBeNull();
  mockWindows[0].emit('closed');
  await outcome;

  await expect(signIn(true, colours)).resolves.toBeNull();
  expect(mockWindows).toHaveLength(1);
});

it('does not use a renewal that is answered after a sign-out', async () => {
  await signInAs('ann');
  const renewal = held<object>();
  mockRenew.mockReturnValueOnce(renewal.promise);
  const late = signIn(true, colours);
  await settle();
  await signOut(notKept);

  renewal.resolve(tokensOf('ann'));

  await expect(late).resolves.toBeNull();
  expect(storedToken()).toBeUndefined();
});

it('opens no sign-in window for a renewal that fails after a sign-out', async () => {
  await signInAs('ann');
  const renewal = held<object>();
  mockRenew.mockReturnValueOnce(renewal.promise);
  const late = signIn(true, colours);
  await settle();
  await signOut(notKept);
  await signInAs('ben');

  renewal.reject(new Error('The session has ended'));

  await expect(late).resolves.toBeNull();
  expect(mockWindows).toHaveLength(0);
  expect(storedToken()).toBe('ben refresh');
});

it('closes an open sign-in window at a sign-out', async () => {
  const open = signIn(true, colours);
  await settle();
  expect(mockWindows).toHaveLength(1);
  const closed = jest.fn();
  mockWindows[0].on('closed', closed);

  const outcome = expect(open).resolves.toBeNull();
  await signOut(notKept);

  await outcome;
  expect(closed).toHaveBeenCalledTimes(1);
});

/** Asks for the sign-in as a window does when it starts and while it is open. */
async function expectNobodySignedIn() {
  const windows = mockWindows.length;
  const renewals = mockRenew.mock.calls.length;
  const atStart = signIn(true, colours);
  await settle();
  expect(mockWindows).toHaveLength(windows);
  await expect(atStart).resolves.toBeNull();
  await expect(renewSignIn()).resolves.toBeNull();
  expect(mockRenew).toHaveBeenCalledTimes(renewals);
}

it('stays signed out when the app starts again', async () => {
  await signInAs('ann');
  await signOut(notKept);
  expect(notKept).not.toHaveBeenCalled();
  // The settings keep that somebody signed out, and nothing about who it was.
  expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({
    ssoConfig,
    gitUserConfig: null,
    gitCredentials: null,
    gitAccounts: {},
    refreshToken: null,
    ssoCredentials: null,
    isSignedOut: true,
  });

  await startApp();
  await expectNobodySignedIn();
  await startApp();
  await expectNobodySignedIn();
});

it('signs in by itself at the next start after Login was chosen', async () => {
  await signInAs('ann');
  await signOut(notKept);
  await startApp();
  await signInAs('ben');

  await startApp();
  mockRenew.mockResolvedValueOnce(tokensOf('ben'));
  await expect(signIn(true, colours)).resolves.toEqual(tokensOf('ben'));
  expect(mockRenew).toHaveBeenLastCalledWith('ben refresh');
});

it('stays signed out at the next start when the chosen sign-in is cancelled', async () => {
  await signOut(notKept);
  await startApp();
  const chosen = signIn(false, colours);
  await settle();
  const outcome = expect(chosen).resolves.toBeNull();
  mockWindows[0].emit('closed');
  await outcome;

  await startApp();
  await expectNobodySignedIn();
});

it('signs in by itself when the app was only closed', async () => {
  await signInAs('ann');

  await startApp();
  mockRenew.mockResolvedValueOnce(tokensOf('ann'));
  await expect(signIn(true, colours)).resolves.toEqual(tokensOf('ann'));
  expect(mockRenew).toHaveBeenLastCalledWith('ann refresh');
});

it('opens the sign-in page at each start after the sign-in has expired', async () => {
  await signInAs('ann');
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockRenew.mockRejectedValue(new Error('The session has ended'));

  for (const windows of [1, 2]) {
    await startApp();
    const atStart = signIn(true, colours);
    await settle();
    expect(mockWindows).toHaveLength(windows);
    const outcome = expect(atStart).resolves.toBeNull();
    mockWindows[windows - 1].emit('closed');
    await outcome;
  }
});

it.each([null, 'false', 0, {}])(
  'signs nobody in by itself when the stored mark is %j',
  async (isSignedOut) => {
    fs.writeFileSync(
      settingsFile(),
      JSON.stringify({ ssoConfig, isSignedOut }),
    );
    await startApp();
    await expectNobodySignedIn();

    await signInAs('ann');
    await startApp();
    mockRenew.mockResolvedValueOnce(tokensOf('ann'));
    await expect(signIn(true, colours)).resolves.toEqual(tokensOf('ann'));
  },
);

it('signs out and says so when the settings cannot be written', async () => {
  await signInAs('ann');
  mockCanWrite = false;
  const reported = collectErrors();
  // The person learns it at once, also when the service takes long.
  let toldBefore = false;
  mockRevoke.mockImplementation(async () => {
    toldBefore = notKept.mock.calls.length > 0;
  });

  await expect(signOut(notKept)).resolves.toBeUndefined();

  expect(notKept).toHaveBeenCalledTimes(1);
  expect(reported).toEqual([[notKeptReport, 'Error EACCES']]);
  expect(mockRevoke).toHaveBeenCalledWith('ann refresh');
  expect(toldBefore).toBe(true);
  await expectNobodySignedIn();
});

it.each(['still waits', 'has failed'])(
  'opens the sign-in page for Login after a Logout that was not kept and %s',
  async (atService) => {
    await signInAs('ann');
    collectErrors();
    const revocation = held<void>();
    mockRevoke.mockReturnValue(revocation.promise);
    mockCanWrite = false;
    const signedOut = signOut(notKept);
    mockCanWrite = true;
    if (atService === 'has failed') {
      revocation.reject(new Error('unreachable'));
      await signedOut;
    }
    // The service would still renew the sign-in that is left in the settings.
    expect(storedToken()).toBe('ann refresh');
    mockRenew.mockResolvedValue(tokensOf('ann'));

    // A Login that is cancelled leaves everything as it was.
    const cancelled = signIn(false, colours);
    await settle();
    expect(mockRenew).not.toHaveBeenCalled();
    expect(mockWindows).toHaveLength(1);
    const outcome = expect(cancelled).resolves.toBeNull();
    mockWindows.pop()?.emit('closed');
    await outcome;
    await expectNobodySignedIn();

    await signInAs('ben');
    expect(mockRenew).not.toHaveBeenCalled();
    revocation.resolve();
    await signedOut;
    expect(storedToken()).toBe('ben refresh');

    // From here on the app renews the sign-in of the person who chose Login.
    mockRenew.mockResolvedValue(tokensOf('ben'));
    await expect(signIn(true, colours)).resolves.toEqual(tokensOf('ben'));
    expect(mockRenew).toHaveBeenCalledWith('ben refresh');
  },
);

it('signs out and says so when the settings cannot be read', async () => {
  await signInAs('ann');
  // The error of a damaged file quotes the settings around the damage.
  fs.writeFileSync(settingsFile(), '{"gitUserConfig": ann@example.com}');
  const reported = collectErrors();

  await expect(signOut(notKept)).resolves.toBeUndefined();

  expect(notKept).toHaveBeenCalledTimes(1);
  // The service cannot be told either, because its address is in the settings.
  expect(reported).toEqual([
    [notKeptReport, 'SyntaxError'],
    [serviceReport, 'SyntaxError'],
  ]);
  await expectNobodySignedIn();
});

it('opens the sign-in page for Login when the mark is damaged and a sign-in is kept', async () => {
  await signInAs('ann');
  const settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  fs.writeFileSync(
    settingsFile(),
    JSON.stringify({ ...settings, isSignedOut: 'damaged' }),
  );
  await startApp();
  expect(storedToken()).toBe('ann refresh');

  await signInAs('ben');

  expect(mockRenew).not.toHaveBeenCalled();
  expect(storedToken()).toBe('ben refresh');
});

it('never renews the last person when the next sign-in cannot be renewed or kept', async () => {
  await signInAs('ann');
  collectErrors();
  mockCanWrite = false;
  await signOut(notKept);

  const chosen = signIn(false, colours);
  await settle();
  completePage('ben', { access_token: 'ben access' });
  await expect(chosen).resolves.toEqual({ access_token: 'ben access' });

  expect(storedToken()).toBe('ann refresh');
  await expect(renewSignIn()).rejects.toThrow('The session expired');
  expect(mockRenew).not.toHaveBeenCalled();
});

it('never renews the last person when the renewal of the next one is refused', async () => {
  await signInAs('ann');
  collectErrors();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockCanWrite = false;
  mockRevoke.mockRejectedValue(new Error('unreachable'));
  await signOut(notKept);
  await signInAs('ben');
  // The service would still renew the sign-in that is left in the settings.
  expect(storedToken()).toBe('ann refresh');
  mockRenew.mockImplementation(async (token: string) => {
    if (token === 'ben refresh') throw new Error('The session has ended');
    return tokensOf('ann');
  });

  // The settings cannot forget the refused sign-in either, so this Login fails.
  await expect(signIn(false, colours)).rejects.toThrow('EACCES');
  await signInAs('ben');

  expect(mockRenew.mock.calls).toEqual([['ben refresh']]);
});

describe('on a computer without a password store', () => {
  beforeEach(() => {
    mockIsSafe = false;
  });

  it('forgets the sign-in of this session at Logout and stays signed out', async () => {
    await signInAs('ann');
    expect(storedToken()).toBeUndefined();

    await signOut(notKept);

    expect(notKept).not.toHaveBeenCalled();
    expect(mockRevoke).toHaveBeenCalledWith('ann refresh');
    await expectNobodySignedIn();
    await startApp();
    await expectNobodySignedIn();
  });

  it('opens the sign-in page for Login after a Logout that was not kept', async () => {
    await signInAs('ann');
    collectErrors();
    mockCanWrite = false;
    await signOut(notKept);
    expect(notKept).toHaveBeenCalledTimes(1);
    await expectNobodySignedIn();
    mockCanWrite = true;

    await signInAs('ben');

    expect(mockRenew).not.toHaveBeenCalled();
    mockRenew.mockResolvedValueOnce(tokensOf('ben'));
    await expect(renewSignIn()).resolves.toEqual(tokensOf('ben'));
    expect(mockRenew).toHaveBeenLastCalledWith('ben refresh');
  });
});
