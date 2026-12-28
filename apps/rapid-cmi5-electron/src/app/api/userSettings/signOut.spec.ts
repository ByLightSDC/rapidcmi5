import { EventEmitter } from 'events';
import type { SignInColours, SignInPalette } from './loginPortal';
import { signIn, signOut } from './sso';

// Only the identity provider, the window and the stored settings are made up.

const mockStored = new Map<string, unknown>();

jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({
    get: (key: string) => mockStored.get(key) ?? null,
    set: (key: string, value: unknown) => mockStored.set(key, value),
    delete: (key: string) => mockStored.delete(key),
  })),
);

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

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Signs the person in and leaves the refresh token in the settings. */
async function signInAs(person: string) {
  mockStored.set('refreshToken', Buffer.from('before').toString('base64'));
  mockRenew.mockResolvedValueOnce(tokensOf(person));
  await signIn(true, colours, true);
}

const storedToken = () => {
  const stored = mockStored.get('refreshToken');
  return stored && Buffer.from(String(stored), 'base64').toString();
};

afterEach(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.resetAllMocks();
  mockWindows.length = 0;
  mockStored.clear();
  mockStored.set('ssoConfig', {
    keycloakUrl: 'https://sign-in.example.com/',
    keycloakRealm: 'realm',
    keycloakClientId: 'client',
    redirectUrl: 'https://app.example.com/callback',
  });
});

it('forgets the sign-in before the service has ended the session', async () => {
  await signInAs('ann');
  const revocation = held<void>();
  mockRevoke.mockReturnValue(revocation.promise);

  const signedOut = signOut();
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
  const report = console.error;
  const reported: unknown[] = [];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    if (args[0] === 'SSO logout failed:') reported.push(args[1]);
    else report(...args);
  });

  await signOut();

  expect(storedToken()).toBeUndefined();
  expect(reported).toEqual([failure]);
});

it('stays signed out for a window that opens until Login is chosen', async () => {
  await signInAs('ann');
  const revocation = held<void>();
  mockRevoke.mockReturnValue(revocation.promise);
  const signedOut = signOut();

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
  await signOut();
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
  await signOut();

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
  await signOut();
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
  await signOut();

  await outcome;
  expect(closed).toHaveBeenCalledTimes(1);
});
