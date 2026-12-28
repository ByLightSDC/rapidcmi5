import type { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';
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
  modal,
  setModal,
  themeColor,
  useToaster,
} from '@rapid-cmi5/ui';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { UserConfigContext } from './contexts/UserConfigContext';
import { AuthContext } from './contexts/AuthContext';
import { detectIsElectron } from './utils/appType';
import { useAppUi } from './contexts/AppUiContext';
import { SettingsDialog } from './settings/SettingsDialog';
import { reasonOf } from './settings/settingsChecks';
import { openIntegrationsModalId } from './settings/openIntegrations';
import { useAppearance } from './styles/ShellThemeProvider';

export function RapidCmi5Wrapper() {
  const isElectron = detectIsElectron();

  const { token, parsedUserToken } = useContext(AuthContext);
  const { gitUser, gitAccounts, ssoConfig, setGitUser, reads } =
    useContext(UserConfigContext);
  const dispatch = useDispatch();
  const displayToaster = useToaster();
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
  // The user menu is not below this component, so it asks through the store.
  const { type: openModalId } = useSelector(modal);
  useEffect(() => {
    if (openModalId !== openIntegrationsModalId) return;
    dispatch(setModal({ type: '', id: null, name: null }));
    settings.open('integrations');
  }, [dispatch, openModalId, settings]);

  const [project, setProject] = useState<OpenProject | null>(null);
  const [editorActions, setEditorActions] = useState<EditorActions | null>(
    null,
  );

  const quizBankURL = ssoConfig.quizBankApiUrl;
  const rangeURL = ssoConfig.rangeRestApiUrl;

  const signInName = parsedUserToken?.name?.toLowerCase();
  const signInEmail = parsedUserToken?.email?.toLowerCase();

  // A form that was filled in before a sign-out still holds these values.
  const filledIn = useRef(new Set<string>());
  useEffect(() => {
    if (signInName) filledIn.current.add(signInName);
    if (signInEmail) filledIn.current.add(signInEmail);
  }, [signInName, signInEmail]);

  /**
   * Keeps the first author that a new or cloned project gets, and no later one.
   * This default outlives the sign-in, so it takes only the fields that the
   * author typed and not what a sign-in filled in.
   */
  const handleOverrideGlobalGitConfig = async (config?: GitUserConfig) => {
    // The shown name can come from the sign-in, so the saved one decides.
    const hasSavedAuthor = !!(gitUser.authorName || gitUser.authorEmail);
    if (!config || hasSavedAuthor || reads.gitUser.state !== 'loaded') return;
    const typed = (value: string) => (filledIn.current.has(value) ? '' : value);
    const author = {
      authorName: typed(config.authorName),
      authorEmail: typed(config.authorEmail),
    };
    if (!author.authorName && !author.authorEmail) return;
    try {
      await setGitUser(author);
    } catch (error) {
      displayToaster({
        message: `Your project is ready, but its author was not saved for the next one. ${reasonOf(error)}`,
        severity: 'error',
      });
    }
  };

  // Git global config overrides the keycloak name and email
  const userFullName = gitUser.authorName || signInName || '';
  const userEmail = gitUser.authorEmail || signInEmail || '';

  return (
    <>
      <RapidCmi5
        handleOverrideGlobalGitConfig={handleOverrideGlobalGitConfig}
        userAuth={{
          token,
          userEmail: userEmail,
          userName: userFullName,
          gitAccounts: gitAccounts.accounts,
          apiUser: signInEmail,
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
