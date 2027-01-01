import type { Credentials, GitUserConfig } from '@rapid-cmi5/cmi5-build-common';
import {
  backupText,
  useEditorPreferences,
  RapidCmi5,
  type EditorActions,
  type OpenProject,
  type OpenExportForm,
  type SettingsSection,
  type ShowCoursePanel,
} from '@rapid-cmi5/react-editor';
import {
  appHeaderVisible,
  breadCrumbVisible,
  themeColor,
  useToaster,
} from '@rapid-cmi5/ui';
import { useContext, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { UserConfigContext } from './contexts/UserConfigContext';
import { AuthContext } from './contexts/AuthContext';
import { detectIsElectron } from './utils/appType';
import { useAppUi } from './contexts/AppUiContext';
import { SettingsDialog } from './settings/SettingsDialog';
import { reasonOf } from './settings/settingsChecks';
import { useAppearance } from './styles/ShellThemeProvider';

export function RapidCmi5Wrapper() {
  const { developerTools } = useEditorPreferences();
  const isElectron = detectIsElectron();

  const { token, parsedUserToken } = useContext(AuthContext);
  const { gitUser, gitAccounts, ssoConfig, setGitUser, reads } =
    useContext(UserConfigContext);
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
    suggestedEdit,
    setSuggestedEdit,
  } = useAppUi();
  const { preference, choose } = useAppearance();
  const resolvedMode = useSelector(themeColor);
  const headerVisible = useSelector(appHeaderVisible);
  const breadcrumbsVisible = useSelector(breadCrumbVisible);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fromExport, setFromExport] = useState<OpenExportForm>();
  const [section, setSection] = useState<SettingsSection>('appearance');
  const [showCoursePanel, setShowCoursePanel] = useState<ShowCoursePanel>();
  const settings = useMemo(
    () => ({
      registerCoursePanel: (show: ShowCoursePanel) => {
        setShowCoursePanel(() => show);
        return () =>
          setShowCoursePanel((previous: ShowCoursePanel | undefined) =>
            previous === show ? undefined : previous,
          );
      },
      open: (next: SettingsSection = 'appearance', origin?: OpenExportForm) => {
        setFromExport(origin);
        setSection(next);
        setSettingsOpen(true);
      },
    }),
    [],
  );

  const [project, setProject] = useState<OpenProject | null>(null);
  // Recent projects has no workspace frame to hide the panels of Developer tools.
  useEffect(() => {
    if (project || developerTools) return;
    if (terminalOpen) setTerminalOpen(false);
    if (aiOpen) closeAiPanel();
  }, [
    project,
    developerTools,
    terminalOpen,
    setTerminalOpen,
    aiOpen,
    closeAiPanel,
  ]);

  const [editorActions, setEditorActions] = useState<EditorActions | null>(
    null,
  );

  const quizBankURL = ssoConfig.quizBankApiUrl;
  const rangeURL = ssoConfig.rangeRestApiUrl;

  const signInName = parsedUserToken?.name?.toLowerCase();
  const signInEmail = parsedUserToken?.email?.toLowerCase();

  /**
   * Keeps the author that a person asked to use for new projects, also over an
   * earlier one. When nobody asked, `typedFields` is given, and only the first
   * author is kept. This default outlives the sign-in, so it then takes only the
   * fields that the author typed and not what a sign-in filled in.
   */
  const handleOverrideGlobalGitConfig = async (
    config?: GitUserConfig,
    _creds?: Credentials,
    typedFields?: (keyof GitUserConfig)[],
  ) => {
    // The shown name can come from the sign-in, so the saved one decides.
    const hasSavedAuthor = !!(gitUser.authorName || gitUser.authorEmail);
    if (!config) return;
    if (typedFields && (hasSavedAuthor || reads.gitUser.state !== 'loaded'))
      return;
    const kept = (field: keyof GitUserConfig) =>
      !typedFields || typedFields.includes(field) ? config[field] : '';
    const author = {
      authorName: kept('authorName'),
      authorEmail: kept('authorEmail'),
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
        developerTools={developerTools}
        chrome={{ headerVisible, breadcrumbsVisible }}
        appearance={{ preference, resolvedMode, setPreference: choose }}
        settings={settings}
        onProjectChange={setProject}
        onEditorActionsChange={setEditorActions}
        onSuggestedEditChange={isElectron ? setSuggestedEdit : undefined}
        suggestedEdit={suggestedEdit}
        assistant={isElectron ? window.assistantApi : undefined}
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
        showCoursePanel={showCoursePanel}
        initialSection={section}
        fromExport={fromExport}
        onClose={() => {
          setSettingsOpen(false);
          setFromExport(undefined);
        }}
        isDesktop={isElectron}
        project={project}
        lastCopy={project ? backupText(project) : undefined}
        backupAction={editorActions?.backupAction ?? null}
        closeRisk={editorActions?.closeRisk}
      />
    </>
  );
}
