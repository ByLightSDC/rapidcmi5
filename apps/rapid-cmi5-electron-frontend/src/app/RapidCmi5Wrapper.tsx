import { Credentials, GitUserConfig } from '@rapid-cmi5/cmi5-build-common';
import {
  backupText,
  RapidCmi5,
  type EditorActions,
  type OpenProject,
  type SettingsSection,
} from '@rapid-cmi5/react-editor';
import {
  appHeaderVisible,
  breadCrumbVisible,
  themeColor,
} from '@rapid-cmi5/ui';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { UserConfigContext } from './contexts/UserConfigContext';
import { AuthContext } from './contexts/AuthContext';
import { detectIsElectron } from './utils/appType';
import { useAppUi } from './contexts/AppUiContext';
import { SettingsDialog } from './settings/SettingsDialog';
import { useAppearance } from './styles/ShellThemeProvider';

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
  const { preference, choose } = useAppearance();
  const resolvedMode = useSelector(themeColor);
  const headerVisible = useSelector(appHeaderVisible);
  const breadcrumbsVisible = useSelector(breadCrumbVisible);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [section, setSection] = useState<SettingsSection>('appearance');
  const settings = useMemo(
    () => ({
      open: (next: SettingsSection = 'appearance') => {
        setSection(next);
        setSettingsOpen(true);
      },
    }),
    [],
  );
  const [project, setProject] = useState<OpenProject | null>(null);
  const [editorActions, setEditorActions] = useState<EditorActions | null>(
    null,
  );

  const quizBankURL = ssoConfig?.quizBankApiUrl;
  const rangeURL = ssoConfig?.rangeRestApiUrl;

  const signInName: string = parsedUserToken?.['name']?.toLowerCase() ?? '';
  const signInEmail: string = parsedUserToken?.['email']?.toLowerCase() ?? '';

  // A form or a creation that began before the sign-in changed or ended still
  // holds the values from then, so each value of this session is remembered.
  const signInNames = useRef(new Set<string>());
  const signInEmails = useRef(new Set<string>());
  useEffect(() => {
    if (signInName) signInNames.current.add(signInName);
    if (signInEmail) signInEmails.current.add(signInEmail);
  }, [signInName, signInEmail]);

  const handleOverrideGlobalGitConfig = (
    config?: GitUserConfig,
    creds?: Credentials,
  ) => {
    if (config) {
      // The general default outlives the sign-in, so it takes only what a
      // person typed and not what the sign-in filled in.
      const isName =
        !gitUser?.authorName && signInNames.current.has(config.authorName);
      const isEmail =
        !gitUser?.authorEmail && signInEmails.current.has(config.authorEmail);
      setGitUser({
        authorName: isName ? '' : config.authorName,
        authorEmail: isEmail ? '' : config.authorEmail,
      });
    }
    if (setGitCredentials && creds) {
      setGitCredentials(creds);
    }
  };

  // Git global config overrides the keycloak name and email
  const userFullName = gitUser?.authorName || signInName;
  const userEmail = gitUser?.authorEmail || signInEmail;

  return (
    <>
      <RapidCmi5
        handleOverrideGlobalGitConfig={handleOverrideGlobalGitConfig}
        userAuth={{
          token,
          userEmail: userEmail,
          userName: userFullName,
          gitCredentials,
          apiUser: signInEmail || undefined,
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
        appearance={{ preference, resolvedMode, setPreference: choose }}
        settings={settings}
        onProjectChange={setProject}
        onEditorActionsChange={setEditorActions}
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
      <SettingsDialog
        open={settingsOpen}
        initialSection={section}
        onClose={() => setSettingsOpen(false)}
        isDesktop={isElectron}
        project={project}
        lastCopy={project ? backupText(project) : undefined}
        backupAction={editorActions?.backupAction ?? null}
        closeRisk={editorActions?.closeRisk}
      />
    </>
  );
}
