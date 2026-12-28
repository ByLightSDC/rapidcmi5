import {
  createContext,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { detectIsElectron } from '../utils/appType';
import {
  checkGitAccount,
  serverOf,
  signInAddresses,
  type GitAccount,
  type GitUserConfig,
  type SavedGitAccounts,
  type SaveSSOResult,
  type SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import { forgetTypedAccountFor } from '@rapid-cmi5/react-editor';
import { config } from '@rapid-cmi5/ui';

export interface CertInfo {
  id: string;
  filename: string;
  addedAt: string;
  subject?: string;
}

/** A setting that is read on its own, so that one failure hides no other. */
export type SettingName = 'gitUser' | 'gitAccounts' | 'ssoConfig' | 'certs';

export type SettingRead =
  | { state: 'loading' | 'loaded' }
  | { state: 'failed'; error: unknown };

export interface UserConfigContextType {
  gitUser: GitUserConfig;
  /** Every write fails when it was not stored, and shows nothing new then. */
  setGitUser: (config: GitUserConfig) => Promise<void>;
  gitAccounts: SavedGitAccounts;
  /** Keeps a sign-in for its server, in place of the one that was there. */
  saveGitAccount: (account: GitAccount) => Promise<void>;
  /** Gives the sign-in of an earlier version to a server. */
  bindGitAccount: (server: string) => Promise<void>;
  /** With null, removes the sign-in of an earlier version. */
  removeGitAccount: (origin: string | null) => Promise<void>;
  ssoConfig: SSOConfig;
  /** Can also name fields that the desktop app refuses. */
  setSSOConfig: (config: SSOConfig) => Promise<SaveSSOResult>;
  reads: Record<SettingName, SettingRead>;
  readAgain: (name: SettingName) => Promise<void>;
  // Certificates
  certs: CertInfo[];
  addCert: (filename: string, contents: string) => Promise<void>;
  removeCert: (id: string) => Promise<void>;
  refreshCerts: () => Promise<void>;
}

const asyncNoop = async () => {
  return;
};

const noAuthor: GitUserConfig = { authorName: '', authorEmail: '' };
const noAccounts: SavedGitAccounts = {
  accounts: [],
  unreadable: [],
  hasUnboundAccount: false,
  keptAfterRestart: false,
};
const noSignIn: SSOConfig = {
  keycloakClientId: '',
  keycloakRealm: '',
  keycloakScope: 'profile',
  keycloakUrl: '',
  rangeRestApiUrl: '',
  quizBankApiUrl: '',
  ssoEnabled: false,
  redirectUrl: '',
};

const readsIn = (
  state: 'loading' | 'loaded',
): Record<SettingName, SettingRead> => ({
  gitUser: { state },
  gitAccounts: { state },
  ssoConfig: { state },
  certs: { state },
});

/* 
  This context exists to have a global user configuration management point.
  Currently this is focused mainly on the Electron side but should be expanded for the web application.
  A user should be able to configure something once and have it track across all courses and repos in their application,
  they should not be required to type in things such as urls or username and email over and over again.
*/
export const UserConfigContext = createContext<UserConfigContextType>({
  gitUser: noAuthor,
  setGitUser: asyncNoop,
  gitAccounts: noAccounts,
  saveGitAccount: asyncNoop,
  bindGitAccount: asyncNoop,
  removeGitAccount: asyncNoop,
  ssoConfig: noSignIn,
  setSSOConfig: async () => ({ saved: true }),
  reads: readsIn('loaded'),
  readAgain: asyncNoop,
  certs: [],
  addCert: asyncNoop,
  removeCert: asyncNoop,
  refreshCerts: asyncNoop,
});

interface UserConfigProps {
  children: ReactNode;
}

function getWebSSOConfig(): SSOConfig {
  return {
    keycloakClientId: config.KEYCLOAK_CLIENT_ID || '',
    keycloakRealm: config.KEYCLOAK_REALM || '',
    keycloakScope: config.KEYCLOAK_SCOPE || '',
    keycloakUrl: config.KEYCLOAK_URL || '',
    rangeRestApiUrl: config.DEVOPS_API_URL || '',
    quizBankApiUrl: config.QUIZBANK_API_URL || '',
    ssoEnabled: config.KEYCLOAK_URL ? true : false,
    redirectUrl: '',
  };
}

const GIT_USER_STORAGE_KEY = 'rapidcmi5.gitUser';

function readWebAuthor(): GitUserConfig {
  const stored = localStorage.getItem(GIT_USER_STORAGE_KEY);
  if (!stored) return noAuthor;
  try {
    const parsed: Partial<Record<keyof GitUserConfig, unknown>> | null =
      JSON.parse(stored);
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return {
      authorName: text(parsed?.authorName),
      authorEmail: text(parsed?.authorEmail),
    };
  } catch {
    // A damaged value counts as none, and the next save replaces it.
    return noAuthor;
  }
}

/** What the author chose in Settings replaces what was typed for a server. */
function forgetTyped(server: string) {
  const origin = serverOf(server);
  if (origin) forgetTypedAccountFor(origin);
}

const settingNames: SettingName[] = [
  'gitUser',
  'gitAccounts',
  'ssoConfig',
  'certs',
];

export default function UserConfig({ children }: UserConfigProps) {
  const isElectron = detectIsElectron();

  const [gitUser, setGitUserState] = useState(noAuthor);
  const [gitAccounts, setGitAccountsState] = useState(noAccounts);
  const [ssoConfig, setSsoConfigState] = useState(() =>
    isElectron ? noSignIn : getWebSSOConfig(),
  );
  const [certs, setCerts] = useState<CertInfo[]>([]);
  const [reads, setReads] = useState(() => readsIn('loading'));
  // Goes up with each read and write, so that a late read never replaces a
  // value that was saved after it had started.
  const changes = useRef({
    gitUser: 0,
    gitAccounts: 0,
    ssoConfig: 0,
    certs: 0,
  });

  const readAgain = useCallback(
    async (name: SettingName) => {
      const change = ++changes.current[name];
      const read = async (): Promise<() => void> => {
        switch (name) {
          case 'gitUser': {
            const author = isElectron
              ? await window.userSettingsApi.getGitUserConfig()
              : readWebAuthor();
            return () => setGitUserState(author ?? noAuthor);
          }
          case 'gitAccounts': {
            // The web app keeps them in memory only, so there is nothing to read.
            if (!isElectron) return () => undefined;
            const accounts = await window.userSettingsApi.getGitAccounts();
            return () => setGitAccountsState(accounts);
          }
          case 'ssoConfig': {
            if (!isElectron) return () => undefined;
            const signIn = await window.userSettingsApi.getSSOConfig();
            // Settings of an earlier version can lack a field that came later,
            // and hold null for an address that was never set.
            const next: SSOConfig = { ...noSignIn, ...signIn };
            for (const name of signInAddresses) next[name] ??= '';
            return () => setSsoConfigState(next);
          }
          case 'certs': {
            if (!isElectron) return () => undefined;
            const list = await window.userSettingsApi.listCerts();
            return () => setCerts(list);
          }
        }
      };
      setReads((before) => ({ ...before, [name]: { state: 'loading' } }));
      let show: () => void = () => undefined;
      let result: SettingRead;
      try {
        show = await read();
        result = { state: 'loaded' };
      } catch (error) {
        console.error(`Could not read the setting ${name}:`, error);
        result = { state: 'failed', error };
      }
      if (change !== changes.current[name]) return;
      show();
      setReads((before) => ({ ...before, [name]: result }));
    },
    [isElectron],
  );

  // Load persisted values on mount
  useEffect(() => {
    settingNames.forEach((name) => readAgain(name));
  }, [readAgain]);

  /** Shows a value that was just written. A read that failed is over then too. */
  const saved = useCallback((name: SettingName, show: () => void) => {
    changes.current[name] += 1;
    show();
    setReads((before) => ({ ...before, [name]: { state: 'loaded' } }));
  }, []);

  const setGitUser = useCallback(
    async ({ authorName, authorEmail }: GitUserConfig) => {
      const author = { authorName, authorEmail };
      if (isElectron) {
        await window.userSettingsApi.setGitUserConfig(author);
      } else {
        localStorage.setItem(GIT_USER_STORAGE_KEY, JSON.stringify(author));
      }
      saved('gitUser', () => setGitUserState(author));
    },
    [isElectron, saved],
  );

  const saveGitAccount = useCallback(
    async (account: GitAccount) => {
      if (isElectron) {
        const next = await window.userSettingsApi.saveGitAccount(account);
        forgetTyped(account.origin);
        saved('gitAccounts', () => setGitAccountsState(next));
        return;
      }
      const checked = checkGitAccount(account);
      if ('problems' in checked) throw new Error('This sign-in is not valid.');
      forgetTyped(account.origin);
      setGitAccountsState((before) => ({
        ...before,
        accounts: [
          ...before.accounts.filter(
            ({ origin }) => origin !== checked.value.origin,
          ),
          checked.value,
        ].sort((a, b) => (a.origin < b.origin ? -1 : 1)),
      }));
    },
    [isElectron, saved],
  );

  const bindGitAccount = useCallback(
    async (server: string) => {
      const next = await window.userSettingsApi.bindGitAccount(server);
      forgetTyped(server);
      saved('gitAccounts', () => setGitAccountsState(next));
    },
    [saved],
  );

  const removeGitAccount = useCallback(
    async (origin: string | null) => {
      if (isElectron) {
        const next = await window.userSettingsApi.removeGitAccount(origin);
        if (origin) forgetTyped(origin);
        saved('gitAccounts', () => setGitAccountsState(next));
        return;
      }
      if (origin) forgetTyped(origin);
      setGitAccountsState((before) => ({
        ...before,
        accounts: before.accounts.filter(
          (account) => account.origin !== origin,
        ),
      }));
    },
    [isElectron, saved],
  );

  const setSSOConfig = useCallback(
    async (signIn: SSOConfig) => {
      const result = await window.userSettingsApi.setSSOConfig(signIn);
      if (result.saved) {
        saved('ssoConfig', () => setSsoConfigState(signIn));
      }
      return result;
    },
    [saved],
  );

  const refreshCerts = useCallback(async () => {
    if (isElectron) {
      const certList = await window.userSettingsApi.listCerts();
      setCerts(certList);
    }
  }, [isElectron]);

  const addCert = useCallback(
    async (filename: string, contents: string) => {
      if (isElectron) {
        await window.userSettingsApi.addCert(filename, contents);
        await refreshCerts();
      }
    },
    [isElectron, refreshCerts],
  );

  const removeCert = useCallback(
    async (id: string) => {
      if (isElectron) {
        await window.userSettingsApi.removeCert(id);
        await refreshCerts();
      }
    },
    [isElectron, refreshCerts],
  );

  const value = useMemo(
    () => ({
      gitUser,
      setGitUser,
      gitAccounts,
      saveGitAccount,
      bindGitAccount,
      removeGitAccount,
      ssoConfig,
      setSSOConfig,
      reads,
      readAgain,
      certs,
      addCert,
      removeCert,
      refreshCerts,
    }),
    [
      gitUser,
      setGitUser,
      gitAccounts,
      saveGitAccount,
      bindGitAccount,
      removeGitAccount,
      ssoConfig,
      setSSOConfig,
      reads,
      readAgain,
      certs,
      addCert,
      removeCert,
      refreshCerts,
    ],
  );

  return (
    <UserConfigContext.Provider value={value}>
      {children}
    </UserConfigContext.Provider>
  );
}
