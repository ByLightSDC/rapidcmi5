import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import { PanelLeftClose } from 'lucide-react';
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from 'react-resizable-panels';
import { ChangesPanelContext } from '../features/changes/ChangesPanelContext';
import {
  useEditorPreferences,
  saveEditorPreferences,
} from './useEditorPreferences';
import { CompactBar } from './CompactBar';
import { FailureNotice, type ActionFailure } from './FailureNotice';
import type {
  BackupAction,
  EditorActions,
  HostOptions,
  OpenProject,
} from './hostOptions';
import { KeptPanel } from './KeptPanel';
import type { ProjectActions } from './ProjectMenu';
import { WritingShortcuts } from './WritingShortcuts';
import { Rail, type GitIndicator } from './Rail';
import type { SaveView } from './SaveState';
import {
  editingAreaMinWidth,
  sidePanelDefaultShare,
  sidePanelMinWidth,
  ShowEditorContext,
  srOnly,
  useRailHidden,
  type ControlId,
  type RegisterControl,
} from './shellLayout';
import {
  chatLayout,
  PanelTitle,
  ToolButton,
  controlSizes,
  readingLayout,
  reviewLayout,
} from '@rapid-cmi5/ui';
import { useElementWidth } from '../hooks/useElementWidth';
import { useWorkspaceLayout, WorkspacePanelsContext } from './WorkspacePanels';
import { WorkspaceHeader } from './WorkspaceHeader';
import {
  availableTools,
  hasDeveloperTools,
  menuOrder,
  railOrder,
  toolLabel,
  type PanelTool,
  type WorkspaceToolId,
} from './workspaceTools';

export interface WorkspaceFrameProps {
  host: Pick<
    HostOptions,
    | 'developerTools'
    | 'chrome'
    | 'appearance'
    | 'settings'
    | 'terminal'
    | 'ai'
    | 'assistant'
    | 'suggestedEdit'
    | 'onProjectChange'
    | 'onEditorActionsChange'
  >;
  projectId: string;
  project: OpenProject;
  backupAction: BackupAction | null;
  /** Leaves the project after saving it. The session decides whether that worked. */
  closeProject: EditorActions['closeProject'];
  closeRisk: EditorActions['closeRisk'];
  actions: ProjectActions;
  exportAction?: ReactNode;
  git: GitIndicator;
  /** The tool whose view is on screen. It changes only after the move succeeded. */
  activeTool: PanelTool;
  panelOpen: boolean;
  /** Moves to a tool and opens its panel. */
  onShowTool: (tool: PanelTool) => void;
  onHidePanel: () => void;
  /** The content of the side panel, or null for a tool that has none. */
  panel: ReactNode;
  /** The editing area of the active tool. */
  children: ReactNode;
  /** The panel at the end, for a host that has assistants. */
  chat?: {
    open: boolean;
    isWorking: boolean;
    toggle: () => void;
    content: (place: {
      /** Whether the chat lies over the slide. */
      covers: boolean;
      /** Whether the rail shows, whose button hides the chat too. */
      hasRail: boolean;
    }) => ReactNode;
  };
  /** Stands at the bottom of the editing area. */
  suggestionBar?: ReactNode;
  save?: SaveView;
  /** The step of a project that is still opening. */
  openingStep?: string;
  /** The control whose action is running. */
  pending?: ControlId;
  failure?: ActionFailure;
}

type FocusRequest =
  | { to: 'heading'; tool: PanelTool }
  | { to: 'control'; tool: PanelTool }
  | { to: 'editor' };

const editorId = 'workspace-editor';

/**
 * The frame around an open project: the header, the icon rail, the side panel
 * and the editing area. It shows what it is given and asks for every change.
 */
export function WorkspaceFrame({
  host,
  projectId,
  project,
  backupAction,
  closeProject,
  closeRisk,
  actions,
  exportAction,
  git,
  activeTool,
  panelOpen,
  onShowTool,
  onHidePanel,
  panel,
  children,
  chat,
  suggestionBar,
  save,
  openingStep,
  pending,
  failure,
}: WorkspaceFrameProps) {
  const { terminal, ai, onProjectChange, onEditorActionsChange } = host;
  const developerTools = hasDeveloperTools(host);
  const opening = openingStep !== undefined;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const openShortcuts = () => setShortcutsOpen(true);

  // The side panel stands beside the editing area while both fit. Where they do
  // not, it stays away until the author asks for it, and then lies on top.
  const { ref: bodyRef, width } = useElementWidth<HTMLDivElement>();
  const layout = useWorkspaceLayout(width, activeTool === 'outline');
  const railHidden = useRailHidden() || layout.focus.open;
  const fits =
    width === undefined || width >= sidePanelMinWidth + editingAreaMinWidth;
  const [raisedTool, setRaisedTool] = useState<PanelTool | null>(null);
  // Only a choice made without room raises the panel, so a later narrowing
  // of the window does not cover the editing area.
  if (fits && raisedTool) setRaisedTool(null);
  const changes = activeTool === 'changes';
  const { inlineChanges } = useEditorPreferences();
  // Keep a typed message with this open project while tools switch.
  const commitDraft = useMemo(() => ({ projectId }), [projectId]);
  const lastShown = useMemo(() => ({ projectId }), [projectId]);
  const [reviewPosition, setReviewPosition] = useState('');
  const [editor, setEditor] = useState<HTMLDivElement | null>(null);
  const [panelActions, setPanelActions] = useState<HTMLDivElement | null>(null);
  const [previousTool, setPreviousTool] = useState(activeTool);
  if (activeTool !== previousTool) {
    setPreviousTool(activeTool);
    if (changes && !fits) setRaisedTool('changes');
  }
  const hasPanel = panel !== null && !layout.focus.open;
  const inline = hasPanel && panelOpen && fits;
  const raised = hasPanel && panelOpen && !fits && raisedTool === activeTool;
  const panelVisible = inline || raised;

  const headingRef = useRef<HTMLHeadingElement>(null);
  const controls = useRef(new Map<ControlId, HTMLElement>());
  const registerControl = useCallback<RegisterControl>((id, element) => {
    if (element) controls.current.set(id, element);
    else controls.current.delete(id);
  }, []);
  // Without the rail, the course menu holds every tool and stands in for its buttons.
  const controlOf = useCallback(
    (id: ControlId) =>
      controls.current.get(id) ?? controls.current.get('project-menu') ?? null,
    [],
  );

  const focusRequest = useRef<FocusRequest | null>(null);
  const focusedRegion = useRef<'rail' | 'panel' | null>(null);

  const showTool = (tool: PanelTool, focusHeading = !railHidden) => {
    focusRequest.current = focusHeading ? { to: 'heading', tool } : null;
    // Nothing changes on screen when the tool shows already, so focus moves now.
    if (focusHeading && panelVisible && tool === activeTool) {
      focusRequest.current = null;
      headingRef.current?.focus();
    }
    if (!fits) setRaisedTool(tool);
    if (tool !== activeTool || !panelOpen) onShowTool(tool);
  };

  const hidePanel = () => {
    focusRequest.current = { to: 'control', tool: activeTool };
    setRaisedTool(null);
    if (fits) onHidePanel();
  };

  const raisedNow = useRef(raised);
  useLayoutEffect(() => {
    raisedNow.current = raised;
  });
  // The editing area takes focus, as it does when a slide opens in it.
  const showEditor = useCallback(() => {
    if (!raisedNow.current) return;
    focusRequest.current = { to: 'editor' };
    focusedRegion.current = null;
    setRaisedTool(null);
  }, []);

  const isPressed = (id: WorkspaceToolId) => {
    if (id === 'chat') return chat?.open ?? false;
    if (id === 'ai') return ai.open;
    if (id === 'terminal') return terminal.open;
    return id === activeTool && (panelVisible || !hasPanel);
  };

  const waits = ['waiting', 'elsewhere'].includes(
    host.suggestedEdit?.state ?? '',
  );
  const newsOf = (isWorking = false) =>
    waits ? 'suggests' : isWorking ? 'working' : undefined;

  const pressTool = (id: WorkspaceToolId) => {
    if (id === 'chat') chat?.toggle();
    else if (id === 'ai') ai.toggle();
    else if (id === 'terminal') terminal.toggle();
    else if (!isPressed(id)) showTool(id);
    else if (hasPanel) hidePanel();
  };

  // Focus follows the author's own choice once it is on screen. A choice that
  // failed, or that a newer one replaced, never moves it.
  useEffect(() => {
    if (failure) focusRequest.current = null;
    const request = focusRequest.current;
    if (!request) return;
    if (request.to === 'heading') {
      if (activeTool !== request.tool || panelVisible !== hasPanel) return;
      if (hasPanel) headingRef.current?.focus();
      else document.getElementById(editorId)?.focus();
    } else if (request.to === 'editor') {
      if (panelVisible) return;
      // What opened in the editing area can have put focus on its own control.
      const area = document.getElementById(editorId);
      if (!area?.contains(document.activeElement)) area?.focus();
    } else {
      if (panelVisible) return;
      controlOf(request.tool)?.focus();
    }
    focusRequest.current = null;
  }, [activeTool, hasPanel, panelVisible, failure, controlOf]);

  // Zooming in or narrowing the window can take away the part that has focus.
  // This runs before the browser paints, because it then drops focus from
  // whatever became hidden.
  useLayoutEffect(() => {
    const lost =
      (focusedRegion.current === 'rail' && railHidden) ||
      (focusedRegion.current === 'panel' && !panelVisible);
    if (!lost) return;
    focusedRegion.current = null;
    controlOf(activeTool)?.focus();
  }, [railHidden, panelVisible, activeTool, controlOf]);

  // Effects that answer one event read the newest values through this, so that
  // a value or callback that is new on every render does not start them again.
  const newest = {
    terminal,
    ai,
    activeTool,
    showTool,
    onProjectChange,
    backupAction,
    closeProject,
    closeRisk,
  };
  const latest = useRef(newest);
  useLayoutEffect(() => {
    latest.current = newest;
  });

  // The last listener stays known, because it is told when it is taken away.
  const hasListener = onEditorActionsChange !== undefined;
  const listener = useRef(onEditorActionsChange);
  useLayoutEffect(() => {
    if (onEditorActionsChange) listener.current = onEditorActionsChange;
  });

  // One stay in one project. It ends with the frame or with the next project.
  const visit = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    visit.current = Symbol(projectId);
    return () => {
      visit.current = null;
    };
  }, [projectId]);

  // Switching Developer tools off takes its tools away, so the author moves to the outline.
  const hadDeveloperTools = useRef(developerTools);
  useEffect(() => {
    const switchedOff = hadDeveloperTools.current && !developerTools;
    hadDeveloperTools.current = developerTools;
    if (!switchedOff) return;
    const now = latest.current;
    const lostPanels = [now.terminal, now.ai].filter(({ open }) => open);
    lostPanels.forEach(({ hide }) => hide());
    if (lostPanels.length || now.activeTool === 'source-control') {
      now.showTool('outline', true);
    }
  }, [developerTools]);

  useEffect(() => {
    const before = document.title;
    document.title = `${project.name} · RapidCMI5`;
    return () => {
      document.title = before;
    };
  }, [project.name]);

  // The host hears about the project only when something it displays changed.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    const shown = JSON.stringify(project);
    if (shown === reported.current) return;
    reported.current = shown;
    latest.current.onProjectChange(project);
  }, [project]);
  useEffect(
    () => () => {
      reported.current = null;
      latest.current.onProjectChange(null);
    },
    [],
  );

  // The host keeps the actions it gets, so they call the newest handlers. After
  // their visit they do nothing, because the handlers may serve another project,
  // and they never call closing safe, because nothing here knows that any more.
  const canBackUp =
    backupAction?.projectId === projectId ? backupAction.available : null;
  useEffect(() => {
    if (!hasListener) return;
    const own = visit.current;
    const isLive = () => own !== null && visit.current === own;
    listener.current?.({
      backupAction:
        canBackUp === null
          ? null
          : {
              projectId,
              available: canBackUp,
              run: () => {
                const backup = latest.current.backupAction;
                const matches = backup?.projectId === projectId;
                if (isLive() && matches && backup.available) backup.run();
              },
            },
      closeProject: async () =>
        isLive()
          ? latest.current.closeProject()
          : { closed: false, reason: 'This project is no longer open here.' },
      closeRisk: () =>
        isLive()
          ? latest.current.closeRisk()
          : { safe: false, what: 'This project is no longer open here.' },
    });
  }, [hasListener, projectId, canBackUp]);
  useEffect(() => {
    if (!hasListener) return undefined;
    return () => listener.current?.(null);
  }, [hasListener]);

  const sidePanelRef = useRef<ImperativePanelHandle>(null);
  // The panel starts at its default size, so only a later change moves it.
  const inlineNow = useRef(inline);
  useEffect(() => {
    if (inlineNow.current === inline) return;
    inlineNow.current = inline;
    if (inline) sidePanelRef.current?.expand();
    else sidePanelRef.current?.collapse();
  }, [inline]);

  const share = (pixels: number) =>
    width === undefined ? 0 : (pixels / width) * 100;
  const minShare = fits ? share(sidePanelMinWidth) : 0;
  const maxShare =
    fits && width !== undefined ? share(width - editingAreaMinWidth) : 100;

  const resizedPanel = useRef(false);
  useLayoutEffect(() => {
    if (
      !resizedPanel.current &&
      inline &&
      activeTool !== 'source-control' &&
      width
    ) {
      sidePanelRef.current?.resize((readingLayout.outlineWidth / width) * 100);
    }
  }, [activeTool, inline, width]);

  const bar = {
    actionRef: layout.setHeaderActions,
    exportAction,
    project,
    save,
    registerControl,
    menu: {
      ...actions,
      projectId,
      tools: railHidden ? availableTools(menuOrder, host) : [],
      isPressed,
      onTool: pressTool,
      onSettings: () => host.settings.open(),
      onShortcuts: openShortcuts,
      backupAction,
      disabled: opening,
      readOnly: save?.status.kind === 'read-only',
      pending,
    },
  };

  const trackFocus = (event: FocusEvent<HTMLElement>) => {
    const region = event.target.closest('[data-region]');
    const name = region?.getAttribute('data-region');
    focusedRegion.current = name === 'rail' || name === 'panel' ? name : null;
  };

  return (
    <Box
      onFocus={trackFocus}
      onBlur={() => {
        focusedRegion.current = null;
      }}
      sx={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        color: 'var(--rc-text)',
        backgroundColor: 'var(--rc-canvas)',
      }}
    >
      <Box
        component="a"
        href={`#${editorId}`}
        onClick={(event) => {
          // The app has its own addresses, so the link moves focus without changing the address.
          event.preventDefault();
          document.getElementById(editorId)?.focus();
        }}
        sx={{
          ...srOnly,
          '&:focus': {
            clipPath: 'none',
            width: 'auto',
            height: 'auto',
            insetBlockStart: 'var(--rc-gap)',
            insetInlineStart: 'var(--rc-gap)',
            padding: 'var(--rc-gap) var(--rc-row)',
            zIndex: 'tooltip',
            color: 'var(--rc-action-text)',
            backgroundColor: 'var(--rc-action)',
            borderRadius: 'var(--rc-control-radius)',
            outline: 'var(--rc-focus-width) solid var(--rc-focus)',
            outlineOffset: 'var(--rc-focus-width)',
          },
        }}
      >
        Skip to editor
      </Box>
      <WritingShortcuts
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
      <Box component="h1" sx={{ ...srOnly, margin: 0 }}>
        {project.name}
      </Box>
      <Box
        sx={{
          flex: 'none',
          maxHeight: `calc(100% - ${controlSizes.touch}px)`,
          overflowY: 'auto',
        }}
      >
        {host.chrome.headerVisible ? (
          <WorkspaceHeader {...bar} appearance={host.appearance} />
        ) : (
          <CompactBar {...bar} />
        )}
        <Box ref={layout.setToolbar} />
      </Box>
      <Box role="status" sx={{ flex: 'none' }}>
        {opening && (
          <>
            <LinearProgress
              aria-hidden="true"
              sx={{
                '@media (prefers-reduced-motion: reduce)': { display: 'none' },
              }}
            />
            <Typography
              variant="body2"
              sx={{
                paddingInline: 'var(--rc-row)',
                paddingBlock: 'var(--rc-gap)',
                color: 'var(--rc-muted)',
              }}
            >
              {openingStep}
            </Typography>
          </>
        )}
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {!railHidden && (
          <Box data-region="rail" sx={{ display: 'flex', minHeight: 0 }}>
            <Rail
              tools={availableTools(railOrder, host)}
              isPressed={isPressed}
              onTool={pressTool}
              onSettings={() => host.settings.open()}
              onShortcuts={openShortcuts}
              git={git}
              assistant={{
                chat: chat?.open ? undefined : newsOf(chat?.isWorking),
                ai: newsOf(ai.thinking),
              }}
              disabled={opening}
              pending={pending}
              registerControl={registerControl}
            />
          </Box>
        )}
        <PanelGroup
          direction="horizontal"
          style={{ position: 'relative', flex: 1, width: 'auto', minWidth: 0 }}
        >
          <Panel>
            <Box
              ref={bodyRef}
              sx={{ position: 'relative', height: '100%', minWidth: 0 }}
            >
              <PanelGroup direction="horizontal">
                <Panel
                  id="workspace-side-panel"
                  order={1}
                  ref={sidePanelRef}
                  collapsible
                  collapsedSize={0}
                  defaultSize={
                    inline
                      ? Math.min(
                          Math.max(sidePanelDefaultShare, minShare),
                          maxShare,
                        )
                      : 0
                  }
                  minSize={minShare}
                  maxSize={maxShare}
                  onCollapse={() => {
                    // The author dragged it shut. A collapse of the frame itself comes after the state.
                    if (inlineNow.current) hidePanel();
                  }}
                >
                  <Box
                    component="section"
                    data-region="panel"
                    aria-labelledby="workspace-side-panel-title"
                    onKeyDown={(event: KeyboardEvent) => {
                      if (raised && event.key === 'Escape') hidePanel();
                    }}
                    sx={{
                      display: 'flex',
                      flexDirection: 'column',
                      height: '100%',
                      minHeight: 0,
                      backgroundColor: 'var(--rc-outline)',
                      visibility: panelVisible ? 'visible' : 'hidden',
                      ...(changes && reviewLayout.panel),
                      ...(raised && {
                        position: 'absolute',
                        insetBlock: 0,
                        insetInlineStart: 0,
                        width: changes
                          ? '100%'
                          : `min(100%, ${editingAreaMinWidth / 2}px)`,
                        zIndex: 'drawer',
                        borderInlineEnd: '1px solid var(--rc-divider)',
                        boxShadow: 'var(--rc-shadow)',
                      }),
                    }}
                  >
                    <PanelTitle
                      variant={activeTool === 'files' ? 'files' : undefined}
                      id="workspace-side-panel-title"
                      ref={headingRef}
                      title={
                        changes && reviewPosition
                          ? 'Pull review'
                          : toolLabel(activeTool)
                      }
                      actions={
                        changes && reviewPosition ? (
                          <Box>
                            <Box component="span" sx={reviewLayout.count}>
                              {reviewPosition}
                            </Box>
                          </Box>
                        ) : changes ? (
                          <div ref={setPanelActions} />
                        ) : undefined
                      }
                      hideButton={
                        <ToolButton
                          compact={activeTool === 'outline' || changes}
                          label="Hide side panel"
                          Icon={PanelLeftClose}
                          onClick={hidePanel}
                        />
                      }
                    />
                    <Box
                      sx={{
                        flex: 1,
                        minHeight: 0,
                        overflow: 'auto',
                      }}
                    >
                      <ShowEditorContext.Provider value={showEditor}>
                        {changes ? (
                          <ChangesPanelContext.Provider
                            value={{
                              editor,
                              header: panelActions,
                              showEditor,
                              inlineChanges,
                              commitDraft,
                              lastShown,
                              saveInline: (choice) =>
                                saveEditorPreferences({
                                  inlineChanges: choice,
                                }),
                              setReviewPosition,
                              narrow: !fits,
                              covers: raised,
                              showList: () => showTool('changes', true),
                            }}
                          >
                            {panel}
                          </ChangesPanelContext.Provider>
                        ) : (
                          panel
                        )}
                      </ShowEditorContext.Provider>
                    </Box>
                  </Box>
                </Panel>
                {inline && (
                  <Box
                    component={PanelResizeHandle}
                    aria-label="Resize side panel"
                    onDragging={(dragging) => {
                      if (dragging) resizedPanel.current = true;
                    }}
                    onKeyDown={(event) => {
                      if (
                        ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                          event.key,
                        )
                      )
                        resizedPanel.current = true;
                    }}
                    sx={{
                      width: '1px',
                      backgroundColor: 'var(--rc-divider)',
                      '&:focus-visible, &[data-resize-handle-state="drag"]': {
                        outline: 'var(--rc-focus-width) solid var(--rc-focus)',
                      },
                    }}
                  />
                )}
                <Panel
                  id="workspace-editing-area"
                  order={2}
                  style={{ position: 'relative' }}
                >
                  <Box
                    id={editorId}
                    ref={changes ? setEditor : undefined}
                    aria-hidden={(changes && raised) || undefined}
                    data-skip-target
                    role="region"
                    aria-label="Editor"
                    tabIndex={-1}
                    // A raised panel would cover what has focus here, so it goes away.
                    onFocus={() => setRaisedTool(null)}
                    sx={{
                      height: '100%',
                      overflow: 'auto',
                      // The drawers of the editor have a high layer of their own, which
                      // must stay below the menus, dialogs and side panel.
                      isolation: 'isolate',
                      visibility: changes && raised ? 'hidden' : 'visible',
                      outlineOffset: 'calc(-1 * var(--rc-focus-width))',
                      '&:focus-visible': {
                        outline: 'var(--rc-focus-width) solid var(--rc-focus)',
                      },
                    }}
                  >
                    <WorkspacePanelsContext.Provider
                      value={
                        activeTool === 'outline'
                          ? { ...layout, isCovered: raised }
                          : { ...layout, headerActions: null, toolbar: null }
                      }
                    >
                      {children}
                    </WorkspacePanelsContext.Provider>
                  </Box>
                  {suggestionBar}
                </Panel>
              </PanelGroup>
            </Box>
          </Panel>
          {chat && (
            <KeptPanel
              label={toolLabel('chat')}
              open={chat.open && !layout.focus.open}
              direction="horizontal"
              defaultSize={(chatLayout.width / window.innerWidth) * 100}
              minSize={chatLayout.minShare}
              maxSize={chatLayout.maxShare}
            >
              {(covers) => chat.content({ covers, hasRail: !railHidden })}
            </KeptPanel>
          )}
        </PanelGroup>
      </Box>
      {failure && <FailureNotice failure={failure} anchorOf={controlOf} />}
    </Box>
  );
}
