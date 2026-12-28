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

let signIn: typeof import('./sso').signIn;
let signOut: typeof import('./sso').signOut;
let store: typeof import('./sso').store;

/** Starts the main process again. Only the settings file is left from before. */
async function startApp() {
  jest.resetModules();
  ({ signIn, signOut, store } = await import('./sso'));
}

const mockWindows: EventEmitter[] = [];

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
      isEncryptionAvailable: () => true,
      encryptString: (text: string) => Buffer.from(text),
      decryptString: (bytes: Buffer) => bytes.toString(),
    },
  };
});

const mockRenew = jest.fn();
const mockRevoke = jest.fn();

jest.mock('openid-client', () => ({
  discovery: async () => ({}),
  refreshTokenGrant: (_config: object, token: string) => mockRenew(token),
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

/** Signs the person in and leaves the refresh token in the settings. */
async function signInAs(person: string) {
  store.set('refreshToken', Buffer.from('before').toString('base64'));
  mockRenew.mockResolvedValueOnce(tokensOf(person));
  await signIn(true, colours, true);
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

/** Collects the reports that begin with the text, and lets the others through. */
function collectErrors(text: string) {
  const report = console.error;
  const reported: unknown[] = [];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    if (args[0] === text) reported.push(args[1]);
    else report(...args);
  });
  return reported;
}

afterEach(() => {
  jest.restoreAllMocks();
  fs.chmodSync(mockFolder, 0o755);
  fs.rmSync(mockFolder, { recursive: true });
});

beforeEach(async () => {
  jest.resetAllMocks();
  mockWindows.length = 0;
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
  const failure = new Error('unreachable');
  mockRevoke.mockRejectedValue(failure);
  const reported = collectErrors('SSO logout failed:');

  await signOut(notKept);

  expect(storedToken()).toBeUndefined();
  expect(reported).toEqual([failure]);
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
  const chosen = signIn(true, colours, true);
  await settle();
  const outcome = expect(chosen).rejects.toThrow('Login cancelled');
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

  await expect(late).rejects.toThrow('Signed out');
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

  await expect(late).rejects.toThrow('Signed out');
  expect(mockWindows).toHaveLength(0);
  expect(storedToken()).toBe('ben refresh');
});

it('closes an open sign-in window at a sign-out', async () => {
  const open = signIn(true, colours);
  await settle();
  expect(mockWindows).toHaveLength(1);
  const closed = jest.fn();
  mockWindows[0].on('closed', closed);

  const outcome = expect(open).rejects.toThrow('Login cancelled');
  await signOut(notKept);

  await outcome;
  expect(closed).toHaveBeenCalledTimes(1);
});

/** Asks for the sign-in as a window does when it starts. */
async function expectNoSignInAtStart() {
  const windows = mockWindows.length;
  const atStart = signIn(true, colours);
  await settle();
  expect(mockWindows).toHaveLength(windows);
  await expect(atStart).resolves.toBeNull();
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
    refreshToken: null,
    ssoCredentials: null,
    isSignedOut: true,
  });

  await startApp();
  await expectNoSignInAtStart();
  await startApp();
  await expectNoSignInAtStart();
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
  const chosen = signIn(true, colours, true);
  await settle();
  const outcome = expect(chosen).rejects.toThrow('Login cancelled');
  mockWindows[0].emit('closed');
  await outcome;

  await startApp();
  await expectNoSignInAtStart();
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
    const outcome = expect(atStart).rejects.toThrow('Login cancelled');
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
    await expectNoSignInAtStart();

    await signInAs('ann');
    await startApp();
    mockRenew.mockResolvedValueOnce(tokensOf('ann'));
    await expect(signIn(true, colours)).resolves.toEqual(tokensOf('ann'));
  },
);

it('signs out and says so when the settings cannot be written', async () => {
  await signInAs('ann');
  fs.chmodSync(mockFolder, 0o555);
  const reported = collectErrors('The sign-out could not be kept:');
  // The person learns it at once, also when the service takes long.
  let toldBefore = false;
  mockRevoke.mockImplementation(async () => {
    toldBefore = notKept.mock.calls.length > 0;
  });

  await expect(signOut(notKept)).resolves.toBeUndefined();

  expect(notKept).toHaveBeenCalledTimes(1);
  expect(reported).toEqual([expect.objectContaining({ code: 'EACCES' })]);
  expect(mockRevoke).toHaveBeenCalledWith('ann refresh');
  expect(toldBefore).toBe(true);
  await expectNoSignInAtStart();
});

it('signs out and says so when the settings cannot be read', async () => {
  await signInAs('ann');
  fs.writeFileSync(settingsFile(), '{');
  const reported = collectErrors('The sign-out could not be kept:');

  await expect(signOut(notKept)).resolves.toBeUndefined();

  expect(notKept).toHaveBeenCalledTimes(1);
  expect(reported).toEqual([expect.any(SyntaxError)]);
  await expectNoSignInAtStart();
});
