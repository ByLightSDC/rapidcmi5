/**
 * This allows us to pass top level information from an application to this rapid cmi5 react component.
 * When using via an npm package this is very important.
 */
import {
  Credentials,
  GitAccount,
  GitUserConfig,
  ScenarioApi,
} from '@rapid-cmi5/cmi5-build-common';

import { createContext, useContext } from 'react';

export type ApiUrls = {
  quizBankUrl?: string;
  codeRunnerUrl?: string;
  rangeUrl?: string;
};

export type UserAuth = {
  token?: string;
  userName: string;
  userEmail: string;
  /** Saved Git sign-ins. Each is filled in only for a remote on its origin. */
  gitAccounts?: GitAccount[];
  /** @deprecated It names no server, so it is not used. Pass `gitAccounts`. */
  gitCredentials?: Credentials;
  apiUser?: string;
};

export type AiPanelMode = 'claude' | 'codex' | 'terminal';

export interface RapidCmi5Opts {
  /** Shows Source Control and the terminal. They show unless the host passes false. */
  developerTools?: boolean;
  userAuth?: UserAuth;
  downloadCmi5Player?: () => Promise<Pick<Response, 'blob'>>;
  fetchScenario?: (uuid: string) => Promise<ScenarioApi>;
  /**
   * Gets the commit author of a project that was just created or cloned.
   * Without `typedFields` the person asked to use this author for new projects.
   * With it nobody asked, and it names the parts that the person typed. The
   * others are what the form proposed. The editor never passes the second value,
   * which hosts may still name.
   */
  handleOverrideGlobalGitConfig?: (
    config?: GitUserConfig,
    creds?: Credentials,
    typedFields?: (keyof GitUserConfig)[],
  ) => void;
  apiUrls?: ApiUrls;
  onAiClick?: (mode: AiPanelMode) => void;
  aiThinking?: boolean;
}

const RapidCmi5OptsContext = createContext<RapidCmi5Opts>({});

export const RapidCmi5OptsProvider = ({
  opts,
  children,
}: {
  opts: RapidCmi5Opts;
  children: JSX.Element;
}) => {
  return (
    <RapidCmi5OptsContext.Provider value={opts}>
      {children}
    </RapidCmi5OptsContext.Provider>
  );
};

export const useRapidCmi5Opts = () => useContext(RapidCmi5OptsContext);
