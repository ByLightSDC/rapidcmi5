import type { IpcMainInvokeEvent, WebContents } from 'electron';
import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  GitAccount,
  SavedGitAccounts,
  SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import { ownerChannel } from '../../constants';

// The channels are the ones main.ts registers, on the real settings store in a
// real folder. The window, the password store and the sign-in server are made here.

const mockUserData = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-settings-')),
);
const settingsFile = path.join(mockUserData, 'config.json');
const mockHandlers = new Map<
  string,
  (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
>();
interface Asking {
  sender: WebContents;
  senderFrame: { url: string; parent: null };
  returnValue?: unknown;
}
const mockListeners = new Map<string, (event: Asking) => void>();
const mockSafe = {
  available: true,
  backend: 'gnome_libsecret',
  locks: true,
};
const mockServer = {
  refresh: jest.fn(),
  exchange: jest.fn(),
  revoke: jest.fn(),
};

interface FakeWindow extends EventEmitter {
  webContents: EventEmitter;
  close: () => void;
}
const mockWindows: FakeWindow[] = [];
const mockWarn = jest.fn();

jest.mock('electron', () => {
  const { EventEmitter: Emitter } =
    jest.requireActual<typeof import('events')>('events');
  class BrowserWindow extends Emitter {
    readonly webContents = Object.assign(new Emitter(), { loadURL: jest.fn() });
    readonly loadURL = jest.fn();
    readonly setTitle = jest.fn();
    readonly close = () => void this.emit('closed');
    constructor() {
      super();
      mockWindows.push(this);
    }
  }
  return {
    app: {
      getPath: () => mockUserData,
      getVersion: () => '0.0.0',
      isPackaged: false,
      on: jest.fn(),
      quit: jest.fn(),
      requestSingleInstanceLock: () => false,
      whenReady: () => new Promise(() => undefined),
    },
    BrowserWindow,
    dialog: {
      showMessageBox: async (_window: unknown, options: { message: string }) =>
        mockWarn(options.message),
    },
    nativeTheme: { shouldUseDarkColors: false },
    shell: {},
    safeStorage: {
      isEncryptionAvailable: () => mockSafe.available,
      getSelectedStorageBackend: () => mockSafe.backend,
      encryptString: (text: string) => {
        if (!mockSafe.locks)
          throw new Error('Error while encrypting the text.');
        return Buffer.from(`locked:${text}`);
      },
      decryptString: (data: Buffer) => {
        const text = data.toString();
        if (!mockSafe.available || !text.startsWith('locked:')) {
          throw new Error('Error while decrypting the ciphertext.');
        }
        return text.slice('locked:'.length);
      },
    },
    ipcMain: {
      handle: (
        channel: string,
        run: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
      ) => mockHandlers.set(channel, run),
      on: (channel: string, run: (event: Asking) => void) =>
        mockListeners.set(channel, run),
    },
  };
});
jest.mock('openid-client', () => ({
  discovery: async () => ({}),
  randomPKCECodeVerifier: () => 'verifier',
  calculatePKCECodeChallenge: async () => 'challenge',
  randomState: () => 'state',
  buildAuthorizationUrl: () => new URL('https://sign-in.example.com/auth'),
  authorizationCodeGrant: (_config: unknown, url: URL) =>
    mockServer.exchange(url.href),
  refreshTokenGrant: (_config: unknown, kept: string) =>
    mockServer.refresh(kept),
  tokenRevocation: (_config: unknown, kept: string) => mockServer.revoke(kept),
}));
// The index of this package also loads modules that Jest cannot read here.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual(
    '../../../../../../packages/common/src/lib/utils/accountSettings',
  ),
  ...jest.requireActual(
    '../../../../../../packages/common/src/lib/utils/serverAddress',
  ),
}));
jest.mock('isomorphic-git/http/web', () => ({}));
jest.mock('../../../environments/environment', () => ({
  environment: { production: false, version: '0.0.0' },
}));
jest.mock('../claude/cli', () => ({}));
jest.mock('../codex/cli', () => ({}));
jest.mock('../mcp/main', () => ({}));
jest.mock('../cmi5Builder/build', () => ({
  cmi5Builder: jest.fn(),
  getAssetPath: () => mockUserData,
}));
jest.mock('./certManager', () => ({ applyCustomCerts: jest.fn() }));
jest.mock('../../events/update.events', () => ({
  __esModule: true,
  default: { initAutoUpdateService: jest.fn() },
}));

/** The page in use, and the number that it got when it asked for one. */
let page: Asking;

/** Calls a channel as the preload does, with the page's number first. */
async function call<T = unknown>(name: string, ...args: unknown[]): Promise<T> {
  const run = mockHandlers.get(`userSettingsApi:${name}`);
  if (!run) throw new Error(`Nothing handles ${name}.`);
  // The check of the page reads only the members that Asking has.
  const event = page as unknown as IpcMainInvokeEvent;
  return (await run(event, page.returnValue, ...args)) as T;
}

const onDisk = () => fs.readFileSync(settingsFile, 'utf8');
const stored = (): Record<string, unknown> => JSON.parse(onDisk());
const put = (values: Record<string, unknown>) =>
  fs.writeFileSync(settingsFile, JSON.stringify({ ...stored(), ...values }));
const locked = (text: string) =>
  Buffer.from(`locked:${text}`).toString('base64');

/** Starts the app again, which keeps only what is on the disk. */
async function launch() {
  jest.resetModules();
  mockHandlers.clear();
  mockWindows.length = 0;
  const { setOwnWindow } = await import('../../rendererOwner');
  await import('../../../main');
  // The app's window uses only the events of its page here.
  const sender = new EventEmitter() as unknown as WebContents;
  page = {
    sender,
    senderFrame: { url: 'http://localhost:4200/', parent: null },
  };
  setOwnWindow(sender, () => true);
  mockListeners.get(ownerChannel)?.(page);
}

/** Makes every write of the settings fail, as a full or locked disk does. */
function refuseWrites() {
  fs.chmodSync(mockUserData, 0o500);
}

const git: GitAccount = {
  origin: 'https://git.example.com',
  username: 'ada',
  password: 'made-up',
};
const settings: SSOConfig = {
  ssoEnabled: true,
  keycloakUrl: 'https://sign-in.example.com/',
  redirectUrl: 'https://app.example.com/callback',
  rangeRestApiUrl: 'https://service.example.com',
  quizBankApiUrl: '',
  keycloakRealm: 'realm',
  keycloakClientId: 'client',
  keycloakScope: 'profile',
};
const tokens = (name: string) => ({
  access_token: `${name}-access`,
  refresh_token: `${name}-renew`,
});

let log: jest.SpyInstance;

beforeEach(async () => {
  fs.chmodSync(mockUserData, 0o700);
  fs.rmSync(settingsFile, { force: true });
  Object.assign(mockSafe, {
    available: true,
    backend: 'gnome_libsecret',
    locks: true,
  });
  Object.values(mockServer).forEach((mock) => mock.mockReset());
  mockWarn.mockReset();
  log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  await launch();
});

afterEach(() => jest.restoreAllMocks());
afterAll(() => {
  fs.chmodSync(mockUserData, 0o700);
  fs.rmSync(mockUserData, { recursive: true, force: true });
});

describe('the Git sign-ins', () => {
  test('keeps one for each server over a restart, and none of it in plain text', async () => {
    await call('saveGitAccount', git);
    await call('saveGitAccount', {
      ...git,
      origin: 'https://Other.example.com/team/course.git',
      username: 'grace',
    });
    await launch();

    expect(await call('getGitAccounts')).toEqual({
      accounts: [
        git,
        { ...git, origin: 'https://other.example.com', username: 'grace' },
      ],
      unreadable: [],
      hasUnboundAccount: false,
      keptAfterRestart: true,
    });
    expect(onDisk()).not.toContain('made-up');
    expect(onDisk()).not.toContain('grace');
  });

  test('replaces and removes the one of a server and leaves the others', async () => {
    const other = { ...git, origin: 'https://other.example.com' };
    await call('saveGitAccount', other);
    await call('saveGitAccount', git);
    await call('saveGitAccount', { ...git, password: 'newer' });
    const replaced = await call<SavedGitAccounts>('getGitAccounts');
    expect(replaced.accounts).toEqual([{ ...git, password: 'newer' }, other]);

    const left = await call<SavedGitAccounts>('removeGitAccount', git.origin);
    expect(left.accounts).toEqual([other]);
    await launch();
    expect((await call<SavedGitAccounts>('getGitAccounts')).accounts).toEqual([
      other,
    ]);
  });

  for (const [label, value] of [
    ['nothing', undefined],
    ['a text', 'https://git.example.com'],
    ['no server', { ...git, origin: '' }],
    ['a server without HTTPS', { ...git, origin: 'http://git.example.com' }],
    [
      'a user in the address',
      { ...git, origin: 'https://ada@git.example.com' },
    ],
    ['a server that is no text', { ...git, origin: { a: 1 } }],
    ['no user', { ...git, username: ' ' }],
    ['a user that is no text', { ...git, username: 7 }],
    ['no token', { ...git, password: '' }],
    ['a token with a line break', { ...git, password: 'a\nb' }],
    ['a token that is too long', { ...git, password: 'a'.repeat(10_001) }],
  ]) {
    test(`refuses ${label} and stores nothing`, async () => {
      await expect(call('saveGitAccount', value)).rejects.toThrow('not valid');
      expect(stored().gitAccounts ?? {}).toEqual({});
    });
  }

  for (const value of [undefined, 7, { origin: git.origin }]) {
    test(`does not remove for ${JSON.stringify(value)}`, async () => {
      await call('saveGitAccount', git);
      await expect(call('removeGitAccount', value)).rejects.toThrow(
        'not valid',
      );
      expect((await call<SavedGitAccounts>('getGitAccounts')).accounts).toEqual(
        [git],
      );
    });
  }

  test('reports a write that fails and keeps what was there', async () => {
    await call('saveGitAccount', git);
    refuseWrites();
    await expect(
      call('saveGitAccount', { ...git, password: 'newer' }),
    ).rejects.toThrow('EACCES');
    await expect(call('removeGitAccount', git.origin)).rejects.toThrow(
      'EACCES',
    );
    expect((await call<SavedGitAccounts>('getGitAccounts')).accounts).toEqual([
      git,
    ]);
  });

  test('names a server whose sign-in cannot be read', async () => {
    put({ gitAccounts: { [git.origin]: 'bm90IGxvY2tlZA==' } });
    expect(await call('getGitAccounts')).toMatchObject({
      accounts: [],
      unreadable: [git.origin],
    });
  });
});

describe('the sign-in of an earlier version', () => {
  const { origin, ...credentials } = git;
  beforeEach(() =>
    put({ gitCredentials: locked(JSON.stringify(credentials)) }),
  );

  test('is listed without its content until its server is named', async () => {
    expect(await call('getGitAccounts')).toEqual({
      accounts: [],
      unreadable: [],
      hasUnboundAccount: true,
      keptAfterRestart: true,
    });

    expect(await call('bindGitAccount', origin)).toMatchObject({
      accounts: [git],
      hasUnboundAccount: false,
    });
    expect(stored().gitCredentials).toBeNull();
    await launch();
    expect(await call('getGitAccounts')).toMatchObject({ accounts: [git] });
  });

  test.each(['', 'http://git.example.com', 7, null])(
    'stays as it is when the server is %j',
    async (server) => {
      await expect(call('bindGitAccount', server)).rejects.toThrow('not valid');
      expect(await call('getGitAccounts')).toMatchObject({
        accounts: [],
        hasUnboundAccount: true,
      });
    },
  );

  test('stays as it is when the write fails', async () => {
    refuseWrites();
    await expect(call('bindGitAccount', origin)).rejects.toThrow('EACCES');
    expect(await call('getGitAccounts')).toMatchObject({
      accounts: [],
      hasUnboundAccount: true,
    });
  });

  test('can be removed', async () => {
    expect(await call('removeGitAccount', null)).toMatchObject({
      hasUnboundAccount: false,
    });
    expect(stored().gitCredentials).toBeNull();
  });

  test('serves this session where nothing is stored safely, and stays for the next', async () => {
    mockSafe.backend = 'basic_text';
    const old = stored().gitCredentials;
    expect(await call('bindGitAccount', origin)).toMatchObject({
      accounts: [git],
      hasUnboundAccount: true,
      keptAfterRestart: false,
    });
    expect(stored()).toMatchObject({ gitCredentials: old, gitAccounts: {} });

    await launch();
    expect(await call('getGitAccounts')).toMatchObject({
      accounts: [],
      hasUnboundAccount: true,
    });
    mockSafe.backend = 'gnome_libsecret';
    expect(await call('bindGitAccount', origin)).toMatchObject({
      accounts: [git],
      hasUnboundAccount: false,
    });
    expect(stored().gitCredentials).toBeNull();
  });

  test('stays as it is when it cannot be encrypted for its server', async () => {
    mockSafe.locks = false;
    await expect(call('bindGitAccount', origin)).rejects.toThrow('encrypting');
    expect(await call('getGitAccounts')).toMatchObject({
      accounts: [],
      hasUnboundAccount: true,
    });
  });

  test('is listed also where it cannot be read, and says so when it is used', async () => {
    mockSafe.available = false;
    expect(await call('getGitAccounts')).toMatchObject({
      hasUnboundAccount: true,
      keptAfterRestart: false,
    });
    await expect(call('bindGitAccount', origin)).rejects.toThrow(
      'cannot be read',
    );
  });
});

describe('the commit author', () => {
  const author = { authorName: 'Ada', authorEmail: 'ada@example.com' };

  test('is kept over a restart, and also removed', async () => {
    await call('setGitUserConfig', { ...author, more: 'x' });
    await launch();
    expect(await call('getGitUserConfig')).toEqual(author);
    await call('setGitUserConfig', { authorName: '', authorEmail: '' });
    expect(await call('getGitUserConfig')).toEqual({
      authorName: '',
      authorEmail: '',
    });
  });

  for (const half of [
    { ...author, authorName: '' },
    { ...author, authorEmail: '' },
  ]) {
    test(`is kept when only a part is known: ${JSON.stringify(half)}`, async () => {
      await call('setGitUserConfig', half);
      await launch();
      expect(await call('getGitUserConfig')).toEqual(half);
    });
  }

  for (const [label, value] of [
    ['nothing', null],
    ['a text', 'Ada'],
    ['no email', { authorName: 'Ada' }],
    ['a name that is no text', { ...author, authorName: 5 }],
    ['a name with a line break', { ...author, authorName: 'Ada\nGrace' }],
    ['an email in brackets', { ...author, authorEmail: '<ada@example.com>' }],
    ['a name that is too long', { ...author, authorName: 'a'.repeat(501) }],
  ]) {
    test(`refuses ${label} and keeps the author`, async () => {
      await call('setGitUserConfig', author);
      await expect(call('setGitUserConfig', value)).rejects.toThrow(
        'not valid',
      );
      expect(await call('getGitUserConfig')).toEqual(author);
    });
  }

  test('reports a write that fails', async () => {
    refuseWrites();
    await expect(call('setGitUserConfig', author)).rejects.toThrow('EACCES');
    expect(await call('getGitUserConfig')).toBeNull();
  });
});

describe('the sign-in settings', () => {
  test('keeps the known fields', async () => {
    expect(await call('setSSOConfig', { ...settings, more: 1 })).toEqual({
      saved: true,
    });
    await launch();
    expect(await call('getSSOConfig')).toEqual(settings);
  });

  const refused: [string, unknown, string][] = [
    ['nothing', undefined, 'keycloakUrl'],
    [
      'a switch that is a text',
      { ...settings, ssoEnabled: 'yes' },
      'ssoEnabled',
    ],
    ['another scheme', { ...settings, redirectUrl: 'app://cb' }, 'redirectUrl'],
    [
      'http to another computer',
      { ...settings, rangeRestApiUrl: 'http://service.example.com' },
      'rangeRestApiUrl',
    ],
    ['a number', { ...settings, keycloakRealm: 3 }, 'keycloakRealm'],
    [
      'a long address',
      {
        ...settings,
        quizBankApiUrl: `https://example.com/${'a'.repeat(2048)}`,
      },
      'quizBankApiUrl',
    ],
    ['an empty address', { ...settings, keycloakUrl: '' }, 'keycloakUrl'],
  ];
  for (const [label, value, field] of refused) {
    test(`refuses ${label}, names the field and keeps the rest`, async () => {
      await call('setSSOConfig', settings);
      expect(await call('setSSOConfig', value)).toEqual({
        saved: false,
        problems: expect.objectContaining({ [field]: expect.any(String) }),
      });
      expect(await call('getSSOConfig')).toEqual(settings);
    });
  }

  describe.each([
    'keycloakUrl',
    'redirectUrl',
    'rangeRestApiUrl',
    'quizBankApiUrl',
  ] as const)('that change only %s', (field) => {
    beforeEach(() => call('setSSOConfig', settings));

    test.each(
      field === 'keycloakUrl'
        ? [
            'http://other.example.com/path',
            'http://localhost.example.com/path',
            'https://ada@other.example.com/path',
            'file:///path',
            'other.example.com/path',
          ]
        : [
            'http://other.example.com/path',
            'https://ada@other.example.com/path',
          ],
    )('are refused for %s', async (address) => {
      expect(
        await call('setSSOConfig', { ...settings, [field]: address }),
      ).toEqual({ saved: false, problems: { [field]: expect.any(String) } });
      expect(await call('getSSOConfig')).toEqual(settings);
    });

    if (field !== 'keycloakUrl') return;
    test.each([
      'https://other.example.com/path',
      'http://localhost:4100/path',
      'http://127.0.0.1:4100/path',
      'http://[::1]:4100/path',
    ])('are saved for %s', async (address) => {
      const next = { ...settings, [field]: address };
      expect(await call('setSSOConfig', next)).toEqual({ saved: true });
      expect(await call('getSSOConfig')).toEqual(next);
    });
  });

  test('keeps an old http address until it is changed', async () => {
    const old = {
      ...settings,
      redirectUrl: 'http://app.example.com/callback',
      rangeRestApiUrl: 'http://service.example.com',
    };
    put({ ssoConfig: old });
    const next = { ...old, keycloakScope: 'openid' };
    expect(await call('setSSOConfig', next)).toEqual({ saved: true });
    expect(await call('getSSOConfig')).toEqual(next);

    expect(
      await call('setSSOConfig', {
        ...next,
        redirectUrl: 'http://app.example.com/other',
      }),
    ).toEqual({
      saved: false,
      problems: { redirectUrl: 'Must start with https://' },
    });
    expect(await call('getSSOConfig')).toEqual(next);
  });

  test('ends the present sign-in with the same write', async () => {
    await call('setSSOConfig', settings);
    put({ refreshToken: locked('old-renew') });
    await call('setSSOConfig', { ...settings, keycloakRealm: 'other' });
    expect(stored().refreshToken).toBeNull();
    await expect(call('renewSSO')).rejects.toThrow('expired');
    expect(mockServer.refresh).not.toHaveBeenCalled();
  });

  test('changes nothing when the write fails', async () => {
    await call('setSSOConfig', settings);
    refuseWrites();
    await expect(
      call('setSSOConfig', { ...settings, keycloakRealm: 'other' }),
    ).rejects.toThrow('EACCES');
    expect(await call('getSSOConfig')).toEqual(settings);
  });
});

describe('signing in and out', () => {
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const openWindow = async (byItself = false) => {
    const count = mockWindows.length;
    const result = call('loginSSO', byItself);
    await settle();
    expect(mockWindows).toHaveLength(count + 1);
    return { window: mockWindows[count], result };
  };
  const returnTo = (window: FakeWindow, url: string) => {
    const preventDefault = jest.fn();
    window.webContents.emit('will-redirect', { preventDefault }, url);
    return preventDefault.mock.calls.length > 0;
  };

  beforeEach(async () => {
    await call('setSSOConfig', settings);
    mockServer.exchange.mockResolvedValue(tokens('first'));
    mockServer.refresh.mockResolvedValue(tokens('renewed'));
  });

  test.each([
    ['the address itself', 'https://app.example.com/callback', true],
    ['a query', 'https://app.example.com/callback?code=1&state=2', true],
    ['a query and a fragment', 'https://app.example.com/callback?a=1#b', true],
    ['a longer path', 'https://app.example.com/callback/more?code=1', false],
    ['a longer name', 'https://app.example.com/callbacks?code=1', false],
    ['another port', 'https://app.example.com:8443/callback?code=1', false],
    ['another host', 'https://app.example.com.test/callback?code=1', false],
    ['another scheme', 'http://app.example.com/callback?code=1', false],
    ['a user', 'https://ada@app.example.com/callback?code=1', false],
    ['a user and a word', 'https://ada:x@app.example.com/callback?a=1', false],
    [
      'another host after the address as a user',
      'https://app.example.com@other.example.com/callback?code=1',
      false,
    ],
  ])('takes a return to %s: %#', async (_label, url, isTaken) => {
    const { window, result } = await openWindow();
    expect(returnTo(window, url)).toBe(isTaken);
    if (!isTaken) {
      expect(mockServer.exchange).not.toHaveBeenCalled();
      window.close();
      expect(await result).toBeNull();
      return;
    }
    expect(await result).toEqual(tokens('first'));
    expect(mockServer.exchange).toHaveBeenCalledWith(url);
  });

  test('is renewed after a restart without a window', async () => {
    const { window, result } = await openWindow();
    returnTo(window, settings.redirectUrl);
    await result;
    await launch();
    expect(await call('loginSSO', true)).toEqual(tokens('renewed'));
    expect(mockServer.refresh).toHaveBeenCalledWith('first-renew');
    expect(mockWindows).toHaveLength(0);
    expect(onDisk()).not.toContain('renew"');
  });

  test('stays signed out over a restart until the author signs in', async () => {
    const { window, result } = await openWindow();
    returnTo(window, settings.redirectUrl);
    await result;
    await call('logoutSSO');
    expect(mockServer.revoke).toHaveBeenCalledWith('first-renew');
    expect(stored().refreshToken).toBeNull();

    await launch();
    expect(await call('loginSSO', true)).toBeNull();
    expect(mockWindows).toHaveLength(0);

    const cancelled = await openWindow();
    cancelled.window.close();
    expect(await cancelled.result).toBeNull();
    await launch();
    expect(await call('loginSSO', true)).toBeNull();

    const again = await openWindow();
    returnTo(again.window, settings.redirectUrl);
    expect(await again.result).toEqual(tokens('first'));
    await launch();
    expect(await call('loginSSO', true)).toEqual(tokens('renewed'));
  });

  test('is signed out here also when the server cannot be told', async () => {
    put({ refreshToken: locked('old-renew') });
    mockServer.revoke.mockRejectedValue(new Error('No answer'));
    await call('logoutSSO');
    expect(stored()).toMatchObject({
      isSignedOut: true,
      refreshToken: null,
    });
    expect(log).toHaveBeenCalled();
  });

  test('says when a sign out cannot be stored, and stays signed out while the app runs', async () => {
    refuseWrites();
    await call('logoutSSO');
    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(mockWarn).toHaveBeenCalledWith(
      expect.stringContaining('It may sign you in again the next time'),
    );
    expect(await call('loginSSO', true)).toBeNull();
    expect(mockWindows).toHaveLength(0);
  });

  test('drops a renewal that answers after the sign out', async () => {
    put({ refreshToken: locked('old-renew') });
    let answer: (value: unknown) => void = () => undefined;
    mockServer.refresh.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const renewal = call('renewSSO');
    await settle();
    await call('logoutSSO');
    answer(tokens('late'));
    expect(await renewal).toBeNull();
    expect(stored().refreshToken).toBeNull();
  });

  test('closes an open window when the settings change', async () => {
    const { result } = await openWindow();
    await call('setSSOConfig', { ...settings, keycloakRealm: 'other' });
    expect(await result).toBeNull();
  });

  test('opens one window for two requests', async () => {
    const { window, result } = await openWindow(true);
    const second = call('loginSSO', false);
    await settle();
    expect(mockWindows).toHaveLength(1);
    returnTo(window, settings.redirectUrl);
    expect(await result).toEqual(tokens('first'));
    expect(await second).toEqual(tokens('first'));
  });

  test('reports a refused sign-in', async () => {
    mockServer.exchange.mockRejectedValue(new Error('invalid_grant'));
    const { window, result } = await openWindow();
    const refused = expect(result).rejects.toThrow('invalid_grant');
    returnTo(window, settings.redirectUrl);
    await refused;
  });

  test('opens no window when a renewal during work fails', async () => {
    put({ refreshToken: locked('old-renew') });
    mockServer.refresh.mockRejectedValue(new Error('invalid_grant'));
    await expect(call('renewSSO')).rejects.toThrow('invalid_grant');
    expect(mockWindows).toHaveLength(0);
  });
});

describe.each([
  ['no password store', { available: false }],
  ['the fixed password of basic_text', { backend: 'basic_text' }],
])('a computer with %s', (_label, state) => {
  beforeEach(() => Object.assign(mockSafe, state));

  test('keeps a Git sign-in for this session only and says so', async () => {
    put({ gitAccounts: { [git.origin]: locked('{}') } });
    expect(await call('saveGitAccount', git)).toEqual({
      accounts: [git],
      unreadable: [],
      hasUnboundAccount: false,
      keptAfterRestart: false,
    });
    expect(stored().gitAccounts).toEqual({});
    await launch();
    expect(await call('getGitAccounts')).toMatchObject({ accounts: [] });
  });

  test('signs in for this session and stores nothing of it', async () => {
    await call('setSSOConfig', settings);
    mockServer.exchange.mockResolvedValue(tokens('first'));
    mockServer.refresh.mockResolvedValue(tokens('renewed'));
    const result = call('loginSSO', false);
    await new Promise((resolve) => setImmediate(resolve));
    mockWindows[0].webContents.emit(
      'will-redirect',
      { preventDefault: jest.fn() },
      settings.redirectUrl,
    );
    expect(await result).toEqual(tokens('first'));
    expect(stored().refreshToken).toBeNull();
    expect(await call('renewSSO')).toEqual(tokens('renewed'));
    expect(mockServer.refresh).toHaveBeenCalledWith('first-renew');
    expect(stored().refreshToken).toBeNull();
  });

  test('still saves the author and the sign-in settings', async () => {
    const author = { authorName: 'Ada', authorEmail: 'ada@example.com' };
    await call('setGitUserConfig', author);
    expect(await call('setSSOConfig', settings)).toEqual({ saved: true });
    expect(stored()).toMatchObject({
      gitUserConfig: author,
      ssoConfig: settings,
    });
  });
});
