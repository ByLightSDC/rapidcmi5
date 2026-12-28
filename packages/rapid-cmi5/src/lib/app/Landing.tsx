import '@mdxeditor/editor/style.css';

/**MUI */
import {
  Alert,
  alpha,
  Box,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Typography,
  useTheme,
} from '@mui/material';

import {
  ButtonOptions,
  HiddenHeader,
  RowAction,
  setModal,
} from '@rapid-cmi5/ui';

/** Data */
import { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import {
  ImperativePanelHandle,
  Panel,
  PanelGroup,
  PanelResizeHandle,
} from 'react-resizable-panels';
import { FileStepProvider, useFileStep } from './leaveStep';
import { NavViewMenu } from '../design-tools/rapidcmi5_mdx/menu/NavViewMenu';
import { useDispatch, useSelector } from 'react-redux';
import {
  changeViewMode,
  currentViewMode,
  courseReadError,
} from '../state/store/courseBuilderReducer';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';

import { FileDrawer } from '../design-tools/rapidcmi5_mdx/drawers/FileDrawer';
import RC5FileEditor from '../design-tools/rapidcmi5_mdx/editors/RC5FileEditor';
import RC5VisualEditor from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
import RC5GitEditor from '../design-tools/rapidcmi5_mdx/editors/RC5GitEditor';
import { GitDrawer } from '../design-tools/rapidcmi5_mdx/drawers/GitDrawer';
import { dividerColor } from '@rapid-cmi5/ui';
import SelectProjectHomePage from '../features/projects/SelectProject';
import FolderTroubleNotice from '../features/projects/FolderTroubleNotice';
import StorageLostNotice from '../features/projects/StorageLostNotice';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GitContext } from '../state/session/GitContext';
import { useKeepText } from '../state/session/useKeepText';
import { RC5Context } from '../state/course/RC5Context';

/**
 * Icons
 */

import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import SettingsIcon from '@mui/icons-material/Settings';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { listItemProps } from '../design-tools/rapidcmi5_mdx/drawers/components/LessonTreeNode';
import {
  getSvgStyleIcon,
  StyleIconTypeEnum,
} from '../design-tools/rapidcmi5_mdx/styles/styleSvgConstants';
import { CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';

enum RepoActionEnum {
  Config,
  Delete,
}

/**
 * RapidCMI5 Course Editor Landing
 * View has menu to navigate 3 views
 *
 * @returns
 */
export function Landing() {
  return (
    <FileStepProvider>
      <Editor />
    </FileStepProvider>
  );
}

function Editor() {
  const ask = useFileStep();
  const readError = useSelector(courseReadError);
  const viewMode = useSelector(currentViewMode);
  const themedDividerColor = useSelector(dividerColor);

  const dispatch = useDispatch();
  useEffect(() => {
    dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  }, [dispatch]);
  const {
    currentCourse,
    currentRepo,
    storageEnd,
    folderTrouble,
    folderAccess,
    restoreAccess,
  } = useContext(GitContext);
  const { copyText, downloadText } = useKeepText();
  const { editorRevision, lessonSlides } = useContext(RC5Context);
  // Text typed without a slide would have no file to go to.
  const hasNoSlide = !!currentCourse && lessonSlides.length === 0;
  const { promptDeleteRepo, promptGitConfig } = useRC5Prompts();

  const theme = useTheme();

  const leftPanelRef = useRef<ImperativePanelHandle>(null);
  const [isLeftPanelCollapsed, setIsLeftPanelCollapsed] = useState(false);

  const toggleLeftPanel = () => {
    const panel = leftPanelRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) {
      panel.expand();
    } else {
      panel.collapse();
    }
  };

  const gitIcon = useMemo(() => {
    return getSvgStyleIcon(StyleIconTypeEnum.GIT, {
      color: theme.palette.primary.main,
      fontSize: 'inherit',
    });
  }, [theme.palette.primary.main]);

  /**
   * context menu for course
   */
  const repoActions = [
    {
      tooltip: 'Project Settings',
      icon: <Box sx={{ marginTop: 1 }}> {gitIcon}</Box>,
    },
    {
      tooltip: 'Delete Project',
      icon: <DeleteForeverIcon color="inherit" />,
    },
  ];

  const onRepoContextAction = async (whichAction: number) => {
    if (!currentRepo) {
      return;
    }

    switch (whichAction) {
      case RepoActionEnum.Delete:
        if (await ask()) promptDeleteRepo(currentRepo);
        break;
      case RepoActionEnum.Config:
        promptGitConfig();
        break;
    }
  };

  /**
   * UE closes modals on landing mount
   */
  useEffect(() => {
    dispatch(setModal({ type: '', id: '', name: '' }));
  }, [dispatch]);

  return viewMode === ViewModeEnum.RepoSelector ? (
    <SelectProjectHomePage />
  ) : (
    <Stack
      direction="column"
      sx={{
        width: '100%',
        height: '100%',
        minHeight: 0,
      }}
    >
      {storageEnd === 'lost' && (
        <StorageLostNotice
          reason="lost"
          onCopy={copyText}
          onDownload={downloadText}
        />
      )}
      {folderTrouble && !storageEnd && (
        <FolderTroubleNotice
          trouble={folderTrouble}
          access={folderAccess}
          onGrant={restoreAccess}
          onDownload={downloadText}
        />
      )}
      <Stack
        direction="row"
        sx={{
          width: '100%',
          height: '100%',
          minHeight: 0,
        }}
      >
        <NavViewMenu
          isLeftPanelCollapsed={isLeftPanelCollapsed}
          onToggleLeftPanel={toggleLeftPanel}
        />
        <Divider orientation="vertical" />
        <PanelGroup direction="horizontal">
          <Panel
            ref={leftPanelRef}
            defaultSize={26}
            minSize={0}
            collapsible
            collapsedSize={0}
            onCollapse={() => setIsLeftPanelCollapsed(true)}
            onExpand={() => setIsLeftPanelCollapsed(false)}
            style={{
              overflow: 'hidden',
              transition: 'flex 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          >
            <Stack
              direction="row"
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                width: '100%',
                background: theme.palette.background.default,
                borderBottom: `1px solid ${alpha(theme.palette.divider, 0.15)}`,
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              <HiddenHeader pageTitle={currentRepo || undefined} />
              <Typography
                color="primary.main"
                variant="h1"
                sx={{
                  padding: 2,
                  margin: 0,
                  flex: 1,
                  fontWeight: 'bold',
                  fontSize: '16px',
                  letterSpacing: '0.01em',
                  textTransform: 'uppercase', //'capitalize',
                }}
              >
                {currentRepo}
              </Typography>
              <Stack direction="row" sx={{ marginRight: 2 }}>
                <ButtonOptions
                  optionButton={(
                    handleClick: React.MouseEventHandler<HTMLButtonElement>,
                  ) => {
                    return (
                      <Box
                        sx={{
                          height: '100%',
                          display: 'flex',
                          justifyContent: 'center',
                        }}
                      >
                        <IconButton
                          aria-label="options-menu"
                          disabled={!currentRepo}
                          sx={{
                            color: 'primary',
                            maxHeight: '30px',
                            margin: 'auto',
                          }}
                          onClick={handleClick}
                        >
                          <SettingsIcon fontSize="inherit" color="inherit" />
                        </IconButton>
                      </Box>
                    );
                  }}
                  closeOnClick={true}
                >
                  <List
                    sx={{
                      backgroundColor: theme.nav.fill,
                      color: theme.nav.icon,
                      display: 'flex',
                      flexDirection: 'column',
                      width: '100%',
                      height: 'auto',
                    }}
                    component="nav"
                  >
                    {repoActions.map((option: RowAction, index: number) => (
                      <React.Fragment key={option.tooltip}>
                        {!option.hidden && (
                          <>
                            {index > 0 && <Divider />}
                            <ListItemButton
                              onClick={() => onRepoContextAction(index)}
                            >
                              <ListItemIcon
                                sx={{
                                  padding: '0px',
                                  margin: '0px',
                                  marginRight: '2px',
                                  minWidth: '0px',
                                }}
                              >
                                {option.icon}
                              </ListItemIcon>
                              <ListItemText
                                primary={option.tooltip}
                                slotProps={{ primary: listItemProps }}
                              />
                            </ListItemButton>
                          </>
                        )}
                      </React.Fragment>
                    ))}
                  </List>
                </ButtonOptions>
              </Stack>
            </Stack>

            {viewMode === ViewModeEnum.Designer && (
              <LessonDrawer pickerOnly={!!readError} />
            )}
            {viewMode === ViewModeEnum.CodeEditor && <FileDrawer />}
            {viewMode === ViewModeEnum.GitEditor && <GitDrawer />}
          </Panel>

          <PanelResizeHandle
            style={{
              backgroundColor: themedDividerColor,
              opacity: 0.4,
              width: 1,
            }}
          />
          <Panel>
            {viewMode === ViewModeEnum.Designer && readError && (
              <Alert severity="error">{readError}</Alert>
            )}
            {viewMode === ViewModeEnum.Designer && !readError && hasNoSlide && (
              <Alert severity="info">
                There is no slide to edit. Add a slide, choose one in another
                lesson or course, or check RC5.yaml in Project Files.
              </Alert>
            )}
            {viewMode === ViewModeEnum.Designer &&
              !readError &&
              !hasNoSlide && (
                // Only the visual editor uses current lesson asset context
                <CurrentLessonAssetsContextProvider>
                  <RC5VisualEditor key={editorRevision} />
                </CurrentLessonAssetsContextProvider>
              )}
            {viewMode === ViewModeEnum.CodeEditor && <RC5FileEditor />}
            {viewMode === ViewModeEnum.GitEditor && <RC5GitEditor />}
          </Panel>
        </PanelGroup>
      </Stack>
    </Stack>
  );
}

export default Landing;
