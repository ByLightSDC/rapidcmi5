import { join } from 'path';
import Store from 'electron-store';
import { BrowserWindow, nativeTheme, safeStorage } from 'electron';
import * as oidc from 'openid-client';

import {
  checkGitAccount,
  checkGitAuthor,
  checkSignInSettings,
  readServerAddress,
  type Credentials,
  type GitUserConfig,
  type SavedGitAccounts,
  type SaveSSOResult,
  type SSOConfig,
  type TokenResponse,
} from '@rapid-cmi5/cmi5-build-common';
import { SignInColours, standardSplash } from './loginPortal';

interface StoreSchema {
  ssoConfig: SSOConfig | null;
  gitUserConfig: GitUserConfig | null;
  ssoCredentials: string | null;
  /** The sign-in of an earlier version, which names no server. */
  gitCredentials: string | null;
  /** One encrypted sign-in for each server, under the server's origin. */
  gitAccounts: Record<string, string>;
  refreshToken: string | null;
  /** Is missing until somebody has signed in or out. */
  isSignedOut?: boolean;
}

export const store = new Store<StoreSchema>({
  defaults: {
    ssoConfig: null,
    gitUserConfig: null,
    refreshToken: null,
    ssoCredentials: null,
    gitCredentials: null,
    gitAccounts: {},
  },
});

let _cachedOidc: { key: string; config: oidc.Configuration } | null = null;

async function getOidcConfig(): Promise<oidc.Configuration> {
  const ssoConfig = store.get('ssoConfig') as SSOConfig | null;
  if (!ssoConfig) throw new Error('SSO config not found');

  const key = `${ssoConfig.keycloakUrl}|${ssoConfig.keycloakRealm}|${ssoConfig.keycloakClientId}`;
  if (_cachedOidc?.key === key) return _cachedOidc.config;

  const baseUrl = ssoConfig.keycloakUrl.replace(/\/$/, '');
  const issuerUrl = new URL(`${baseUrl}/realms/${ssoConfig.keycloakRealm}`);

  const config = await oidc.discovery(issuerUrl, ssoConfig.keycloakClientId);
  _cachedOidc = { key, config };
  return config;
}

/**
 * Whether this computer keeps a sign-in safe on its disk. On Linux without a
 * password store, Electron would use a fixed password, which protects nothing.
 */
function canStoreSafely(): boolean {
  return (
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' ||
      safeStorage.getSelectedStorageBackend() !== 'basic_text')
  );
}

const encrypt = (text: string) =>
  safeStorage.encryptString(text).toString('base64');

/** Returns null for a value that cannot be read on this computer now. */
function decrypt(encrypted: string): string | null {
  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
  } catch {
    return null;
  }
}

function decryptCredentials(encrypted: string): Credentials | null {
  const text = decrypt(encrypted);
  if (text === null) return null;
  try {
    const { username, password } = JSON.parse(text) as Partial<Credentials>;
    return typeof username === 'string' && typeof password === 'string'
      ? { username, password }
      : null;
  } catch {
    return null;
  }
}

// Sign-ins that this computer cannot store safely live here until the app ends.
const sessionAccounts = new Map<string, Credentials>();
// Is undefined until a sign-in since the app started, and then the disk decides.
let sessionRefreshToken: string | null | undefined;

/**
 * Lasts from a sign-out to the next chosen sign-in, whichever window asks and
 * also when the app starts again. A stored value that is damaged counts as a
 * sign-out, so that nobody is signed in without having asked for it.
 */
let isSignedOut = store.get('isSignedOut', false) !== false;

/** Lists the Git sign-ins, each with the server it belongs to. */
export function readGitAccounts(): SavedGitAccounts {
  const stored = store.get('gitAccounts') ?? {};
  const accounts: SavedGitAccounts['accounts'] = [];
  const unreadable: string[] = [];
  const origins = new Set([...Object.keys(stored), ...sessionAccounts.keys()]);
  for (const origin of [...origins].sort()) {
    const credentials =
      sessionAccounts.get(origin) ?? decryptCredentials(stored[origin]);
    if (credentials) accounts.push({ origin, ...credentials });
    else unreadable.push(origin);
  }
  return {
    accounts,
    unreadable,
    hasUnboundAccount: Boolean(store.get('gitCredentials')),
    keptAfterRestart: canStoreSafely(),
  };
}

/** Keeps a sign-in for its server, in place of the one that was there. */
export function saveGitAccount(value: unknown): SavedGitAccounts {
  const checked = checkGitAccount(value);
  if ('problems' in checked) throw new Error('This sign-in is not valid.');
  const { origin, ...credentials } = checked.value;
  keepGitAccount(origin, credentials);
  return readGitAccounts();
}

function keepGitAccount(
  origin: string,
  credentials: Credentials,
  /** What is stored in the same write, once the sign-in itself is stored. */
  alsoStore: { gitCredentials?: null } = {},
) {
  const { [origin]: _replaced, ...others } = store.get('gitAccounts') ?? {};
  if (canStoreSafely()) {
    store.set({
      ...alsoStore,
      gitAccounts: {
        ...others,
        [origin]: encrypt(JSON.stringify(credentials)),
      },
    });
    sessionAccounts.delete(origin);
  } else {
    store.set({ gitAccounts: others });
    sessionAccounts.set(origin, credentials);
  }
}

/**
 * Gives the sign-in of an earlier version to the server that the author names.
 * Where it cannot be stored for that server, it stays saved as it is and the
 * author names the server again after the next start.
 */
export function bindGitAccount(server: unknown): SavedGitAccounts {
  const old = store.get('gitCredentials');
  const credentials = old ? decryptCredentials(old) : null;
  if (!credentials) {
    throw new Error(
      'The saved token cannot be read. Remove it and add it again.',
    );
  }
  const checked = checkGitAccount({ ...credentials, origin: server });
  if ('problems' in checked) throw new Error('This server is not valid.');
  keepGitAccount(checked.value.origin, credentials, { gitCredentials: null });
  return readGitAccounts();
}

/** Removes the sign-in of a server, or with null the one that names no server. */
export function removeGitAccount(origin: unknown): SavedGitAccounts {
  if (origin === null) {
    store.set({ gitCredentials: null });
  } else if (typeof origin === 'string') {
    const { [origin]: _removed, ...others } = store.get('gitAccounts') ?? {};
    store.set({ gitAccounts: others });
    sessionAccounts.delete(origin);
  } else {
    throw new Error('This server is not valid.');
  }
  return readGitAccounts();
}

/** Saves who makes the commits. */
export function saveGitAuthor(value: unknown): GitUserConfig {
  // A new project stores only the field that the author typed.
  const checked = checkGitAuthor(value, { mayBeHalf: true });
  if ('problems' in checked) throw new Error('This author is not valid.');
  store.set({ gitUserConfig: checked.value });
  return checked.value;
}

/**
 * Tells why an address may not be set as the return address of the sign-in, or
 * nothing when it may. Every change of that address asks here first.
 */
function returnAddressProblem(address: string): string | undefined {
  const read = readServerAddress(address);
  return 'problem' in read ? read.problem : undefined;
}

/**
 * Saves the sign-in settings. They are used only after a new sign-in, so the
 * present one ends with the same write.
 */
export function saveSSOConfig(value: unknown): SaveSSOResult {
  const saved = store.get('ssoConfig');
  const checked = checkSignInSettings(value, saved);
  if ('problems' in checked) return { saved: false, ...checked };
  const { redirectUrl } = checked.value;
  const problem =
    redirectUrl && redirectUrl !== saved?.redirectUrl
      ? returnAddressProblem(redirectUrl)
      : undefined;
  if (problem) return { saved: false, problems: { redirectUrl: problem } };
  store.set({
    ssoConfig: checked.value,
    refreshToken: null,
    ssoCredentials: null,
  });
  endSignIn();
  return { saved: true };
}

function readStoredRefreshToken(): string | null {
  const stored = store.get('refreshToken');
  return stored ? decrypt(stored) : null;
}

/**
 * Reads what renews the sign-in. After a sign-out that was not kept, the last
 * person's token is still stored, so nothing is read until the next sign-in.
 */
function readRefreshToken(): string | null {
  if (isSignedOut) return null;
  return sessionRefreshToken === undefined
    ? readStoredRefreshToken()
    : sessionRefreshToken;
}

/** Names an error without its text, which can quote the settings or a token. */
function kindOf(error: unknown): string {
  const { name, code }: { name?: unknown; code?: unknown } = Object(error);
  return [name, code].filter((part) => typeof part === 'string').join(' ');
}

/** Keeps what renews the sign-in, on the disk only where that is safe. */
function keepRefreshToken(token: string | undefined) {
  sessionRefreshToken = token ?? null;
  isSignedOut = false;
  try {
    store.set({
      refreshToken: token && canStoreSafely() ? encrypt(token) : null,
      isSignedOut: false,
    });
  } catch (error) {
    // The author is signed in all the same and signs in again after a restart.
    console.error('The sign-in could not be stored:', kindOf(error));
  }
}

// Goes up whenever the present sign-in ends, so that an answer which is still
// under way for it is dropped.
let signInRun = 0;
let signInWindow: BrowserWindow | undefined;
let signingIn: Promise<TokenResponse | null> | undefined;

class SignInCancelled extends Error {
  constructor() {
    super('Login cancelled');
  }
}

/** Ends the present sign-in in memory and closes a sign-in window that is open. */
function endSignIn() {
  signInRun += 1;
  signingIn = undefined;
  sessionRefreshToken = undefined;
  signInWindow?.close();
}

/**
 * Signs in with what is kept of the last sign-in, or else in a window. After a
 * sign-out it is always a window. Returns null when nothing changed: the author
 * cancelled or, when the app asks by itself, has signed out before.
 */
export async function signIn(
  byItself: boolean,
  colours: SignInColours,
): Promise<TokenResponse | null> {
  if (byItself && isSignedOut) return null;
  if (!signingIn) {
    const started = runSignIn(colours).finally(() => {
      if (signingIn === started) signingIn = undefined;
    });
    signingIn = started;
  }
  return signingIn;
}

async function runSignIn(
  colours: SignInColours,
): Promise<TokenResponse | null> {
  const run = signInRun;
  try {
    const tokens = await loginWithRefreshOrRedirect(colours);
    if (run !== signInRun) return null;
    keepRefreshToken(tokens.refresh_token);
    return tokens;
  } catch (error) {
    if (run !== signInRun || error instanceof SignInCancelled) return null;
    throw error;
  }
}

/** Renews the present sign-in without a window. Returns null when it has ended. */
export async function renewSignIn(): Promise<TokenResponse | null> {
  if (isSignedOut) return null;
  const run = signInRun;
  const kept = readRefreshToken();
  if (!kept) throw new Error('The session expired');
  const tokens = await refreshToken(kept);
  if (run !== signInRun) return null;
  keepRefreshToken(tokens.refresh_token ?? kept);
  return tokens;
}

/**
 * Signs out on this computer first, and then tells the sign-in server. The
 * server can take long or fail, and the next person may sign in meanwhile.
 * Without the settings the sign-out lasts only until the app ends, and
 * `onNotKept` is called to say so.
 */
export async function signOut(onNotKept: () => void): Promise<void> {
  let kept = sessionRefreshToken;
  isSignedOut = true;
  endSignIn();
  try {
    kept ??= readStoredRefreshToken();
    // One write keeps the sign-out and forgets the person, or does neither.
    store.set({ isSignedOut: true, refreshToken: null, ssoCredentials: null });
  } catch (error) {
    console.error('The sign-out could not be kept:', kindOf(error));
    onNotKept();
  }
  if (!kept) return;
  try {
    const config = await getOidcConfig();
    await oidc.tokenRevocation(config, kept);
  } catch (error) {
    // The author is signed out here, whether or not the server could be told.
    console.error('SSO logout failed:', kindOf(error));
  }
}

async function loginWithRefreshOrRedirect(
  colours: SignInColours,
): Promise<TokenResponse> {
  const run = signInRun;
  const kept = readRefreshToken();
  if (kept) {
    try {
      return await refreshToken(kept);
    } catch (err) {
      if (run !== signInRun) throw new SignInCancelled();
      console.warn(
        'Refresh token failed, falling back to redirect login:',
        err,
      );
      // The disk can still hold an older sign-in when it refuses the delete.
      sessionRefreshToken = null;
      store.delete('refreshToken');
    }
  }

  return loginSSORedirect(colours);
}

/** The address without its query and fragment, in the form that a request has. */
function withoutQuery(address: string): string {
  const url = new URL(address);
  url.search = '';
  url.hash = '';
  return url.href;
}

export async function loginSSORedirect(
  colours: SignInColours,
): Promise<TokenResponse> {
  const ssoConfig = store.get('ssoConfig') as SSOConfig | null;

  if (!ssoConfig) throw new Error('SSO config not found');
  if (!ssoConfig.redirectUrl)
    throw new Error('SSO redirect URL is not configured');

  // Normalize through URL so the authorize request and the token-exchange
  // request send the byte-identical redirect_uri. openid-client derives the
  // token-exchange redirect_uri from new URL(callback).href with search/hash
  // stripped, which silently rewrites missing paths, default ports, and case
  // — if we don't normalize here too, Keycloak rejects with invalid_grant
  // "Incorrect redirect_uri".
  const redirectUri = withoutQuery(ssoConfig.redirectUrl);
  const run = signInRun;
  const config = await getOidcConfig();

  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
  const state = oidc.randomState();

  const authUrl = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: ssoConfig.keycloakScope || 'openid',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });

  // The author signed out or changed the settings in the meantime.
  if (run !== signInRun) throw new SignInCancelled();

  // The window opens in the appearance the device asks for, like the splash page it shows.
  const palette = nativeTheme.shouldUseDarkColors
    ? colours.dark
    : colours.light;

  return new Promise((resolve, reject) => {
    let handled = false;

    const win = new BrowserWindow({
      width: 800,
      height: 600,
      title: 'Sign In',
      icon: join(
        __dirname,
        'assets',
        process.platform === 'win32' ? 'icon.ico' : 'icon.png',
      ),
      autoHideMenuBar: true,
      backgroundColor: palette.background,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    signInWindow = win;

    // Keycloak requests a client certificate for CAC login.
    // Only update the title — do NOT loadURL here or it cancels the auth navigation.
    // The backgroundColor keeps the window from looking broken while the OS picker is open.
    win.webContents.on('select-client-certificate', () => {
      win.setTitle('CAC Authentication – Select Your Certificate');
    });

    const handleRedirect = async (url: string) => {
      if (handled) return;
      handled = true;
      win.close();

      try {
        const tokens = await oidc.authorizationCodeGrant(config, new URL(url), {
          pkceCodeVerifier: codeVerifier,
          expectedState: state,
        });
        resolve(tokens as unknown as TokenResponse);
      } catch (err) {
        reject(err as Error);
      }
    };

    // will-redirect fires before the browser makes a request to the redirect URI —
    // we capture the code and close the window without ever loading the web app.
    win.webContents.on('will-redirect', (event, url) => {
      if (withoutQuery(url) === redirectUri) {
        event.preventDefault();
        handleRedirect(url);
      }
    });

    win.on('closed', () => {
      if (signInWindow === win) signInWindow = undefined;
      if (!handled) reject(new SignInCancelled());
    });

    // Show generic splash, then navigate to auth URL once it renders.
    win.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(standardSplash(colours))}`,
    );
    win.webContents.once('did-finish-load', () => {
      win.webContents.loadURL(authUrl.href);
    });
  });
}

async function refreshToken(token: string): Promise<TokenResponse> {
  const config = await getOidcConfig();
  const tokens = await oidc.refreshTokenGrant(config, token);
  return tokens as unknown as TokenResponse;
}
