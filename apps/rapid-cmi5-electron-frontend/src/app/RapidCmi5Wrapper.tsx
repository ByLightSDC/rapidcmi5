import { Credentials, GitUserConfig } from '@rapid-cmi5/cmi5-build-common';
import { RapidCmi5 } from '@rapid-cmi5/react-editor';
import {
  appHeaderVisible,
  breadCrumbVisible,
  setTheme,
  themeColor,
  type ProductPreference,
} from '@rapid-cmi5/ui';
import { useContext } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { UserConfigContext } from './contexts/UserConfigContext';
import { AuthContext } from './contexts/AuthContext';
import { detectIsElectron } from './utils/appType';
import { useAppUi } from './contexts/AppUiContext';

export function RapidCmi5Wrapper() {
  const isElectron = detectIsElectron();

  const { token, parsedUserToken } = useContext(AuthContext);
  const { gitUser, gitCredentials, ssoConfig, setGitCredentials, setGitUser } =
    useContext(UserConfigContext);
  const {
    openAiPanel,
    aiThinking,
    aiOpen,
    terminalOpen,
    toggleAiPanel,
    closeAiPanel,
    toggleTerminalPanel,
    setTerminalOpen,
  } = useAppUi();
  const dispatch = useDispatch();
  const theme = useSelector(themeColor);
  const headerVisible = useSelector(appHeaderVisible);
  const breadcrumbsVisible = useSelector(breadCrumbVisible);

  const quizBankURL = ssoConfig?.quizBankApiUrl;
  const rangeURL = ssoConfig?.rangeRestApiUrl;

  const handleOverrideGlobalGitConfig = (
    config?: GitUserConfig,
    creds?: Credentials,
  ) => {
    if (config) {
      setGitUser(config);
    }
    if (setGitCredentials && creds) {
      setGitCredentials(creds);
    }
  };

  // The app stores a light or dark mode only, so following the device means
  // taking its mode now and forgetting the earlier choice.
  const setPreference = (preference: ProductPreference) => {
    if (preference === 'system') {
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      localStorage.removeItem('themeColor');
      dispatch(setTheme(dark ? 'dark' : 'light'));
    } else {
      localStorage.setItem('themeColor', preference);
      dispatch(setTheme(preference));
    }
  };

  // Git global config overrides the keycloak name and email
  const userFullName =
    gitUser?.authorName || parsedUserToken?.name?.toLowerCase() || '';
  const userEmail =
    gitUser?.authorEmail || parsedUserToken?.email?.toLowerCase() || '';

  return (
    <RapidCmi5
      handleOverrideGlobalGitConfig={handleOverrideGlobalGitConfig}
      userAuth={{
        token,
        userEmail: userEmail,
        userName: userFullName,
        gitCredentials,
        apiUser: parsedUserToken?.email?.toLowerCase(),
      }}
      downloadCmi5Player={async () => {
        const response = await fetch('/assets/cc-cmi5-player.zip');
        return response;
      }}
      apiUrls={{
        rangeUrl: rangeURL,
        codeRunnerUrl: rangeURL,
        quizBankUrl: quizBankURL,
      }}
      onAiClick={isElectron ? openAiPanel : undefined}
      aiThinking={isElectron ? aiThinking : false}
      developerTools
      chrome={{ headerVisible, breadcrumbsVisible }}
      appearance={{ preference: theme, resolvedMode: theme, setPreference }}
      terminal={{
        available: isElectron,
        open: terminalOpen,
        toggle: toggleTerminalPanel,
        hide: () => setTerminalOpen(false),
      }}
      ai={{
        available: isElectron,
        enabled: true,
        open: aiOpen,
        thinking: aiThinking,
        toggle: toggleAiPanel,
        hide: closeAiPanel,
      }}
    />
  );
}
