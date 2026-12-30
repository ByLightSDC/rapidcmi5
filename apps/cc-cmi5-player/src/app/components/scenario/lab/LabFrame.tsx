import {
  forwardRef,
  useImperativeHandle,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import {
  ClipboardPaste,
  Clock,
  ExternalLink,
  Grip,
  Keyboard,
  LogIn,
  Maximize,
  Minimize,
  RefreshCw,
} from 'lucide-react';
import {
  barContainer,
  LabIconButton,
  lowWindow,
  shortWindow,
} from './LabButton';
import { LabHeader } from './LabHeader';
import { LabMachineBar } from './LabMachineBar';
import { LabOptions, type LabOption } from './LabOptions';
import { LabStateLine } from './LabStateLine';
import { LabStatePanel } from './LabStatePanel';
import { fitRect, moveRect, sizeRect, startRect } from './labRect';
import type { LabMachine, LabRect, LabTasks, LabView } from './labTypes';
import { useRectGrip, useWindowSpace } from './useRectGrip';

export interface LabFrameHandle {
  /** Puts the focus on Options, for a learner who leaves the console by keyboard. */
  focusHeader(): void;
  /** Puts the focus on the console, or on the panel that stands in for it. */
  focusConsole(): void;
}

export interface LabFrameProps {
  /** The name of the scenario. */
  title: string;
  machines: LabMachine[];
  activeId: string;
  onShowMachine: (id: string) => void;

  view: LabView;
  /** Called from the click itself, so a new tab may open in it. */
  onViewChange: (view: LabView) => void;
  /** Where Restore goes from the full page. */
  restoresTo?: 'docked' | 'floating';
  /** The lesson has no room beside the console, so the console fills the page. */
  narrow?: boolean;
  /** A window can stay mounted while the learner is back in the lesson. */
  hidden?: boolean;
  /** Shows the lesson again while keeping the consoles connected. */
  onBack: () => void;
  /** Ends just the chosen console. */
  onClose: (id: string) => void;
  fullScreen?: boolean;
  /** Leave it out where the browser has no full screen. */
  onFullScreenChange?: (on: boolean) => void;

  /** The place of a floating window. Without one it takes its first place. */
  rect?: LabRect | null;
  onRectChange: (rect: LabRect) => void;
  /** The order of the windows that can lie over each other. A higher one is in front. */
  stack?: number;
  onRaise?: () => void;

  onReconnect: () => void;
  /** Puts the focus on the display of the shown machine. */
  onFocusConsole: () => void;
  onPaste?: () => void;
  onCtrlAltDel?: () => void;
  keyboardOpen?: boolean;
  onKeyboardToggle?: () => void;

  /** When the session began, in milliseconds. Without it there is no clock. */
  startedAt?: number;
  /** Leave it out until the service has answered. */
  tasks?: LabTasks;
  /** The console. The frame hides it when it is not connected and never unmounts it. */
  children: ReactNode;
}

/** Below the dialogs and messages of the player, above everything else. */
function placeStyles(view: LabView, stack: number): SxProps<Theme> {
  const layer = (theme: Theme) =>
    Math.min(theme.zIndex.drawer + 1 + stack, theme.zIndex.modal - 2);
  switch (view) {
    case 'docked':
      return {
        position: 'relative',
        height: '100%',
        // It lies under the floating windows until it is brought to the front.
        ...(stack > 0 && { zIndex: layer }),
      };
    case 'tab':
      return { position: 'relative', height: '100dvh' };
    case 'full':
      return {
        position: 'fixed',
        inset: 0,
        zIndex: (theme) => theme.zIndex.modal - 1,
      };
    case 'floating':
      return {
        position: 'fixed',
        zIndex: layer,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1.5,
        boxShadow: 16,
      };
  }
}

/**
 * The window around a lab console: its header, the bar of machines, the state
 * line and what stands in for a console that is not connected. It shows what it
 * is given and asks for every change.
 */
export const LabFrame = forwardRef<LabFrameHandle, LabFrameProps>(
  function LabFrame(
    {
      title,
      machines,
      activeId,
      onShowMachine,
      view,
      onViewChange,
      restoresTo = 'docked',
      narrow = false,
      hidden = false,
      onBack,
      onClose,
      fullScreen = false,
      onFullScreenChange,
      rect,
      onRectChange,
      stack = 0,
      onRaise,
      onReconnect,
      onFocusConsole,
      onPaste,
      onCtrlAltDel,
      keyboardOpen = false,
      onKeyboardToggle,
      startedAt,
      tasks,
      children,
    },
    ref,
  ) {
    const active = machines.find(({ id }) => id === activeId) ?? machines[0];
    const connection = active?.connection;
    const connected = connection?.kind === 'connected';

    const panelId = useId();
    const inTab = view === 'tab';
    const fillsPage = fullScreen || (narrow && !inTab);
    const shownView = fillsPage ? 'full' : view;
    const floating = shownView === 'floating';

    const root = useRef<HTMLDivElement>(null);
    const optionsButton = useRef<HTMLButtonElement>(null);
    const consoleArea = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [optionsOpen, setOptionsOpen] = useState(false);
    const [tasksOpen, setTasksOpen] = useState(false);
    const [clockShown, setClockShown] = useState(false);

    const space = useWindowSpace(root, floating && Boolean(active));
    // The chosen place is kept, so a window that grows again gives it back.
    const place = rect ? fitRect(rect, space) : startRect(space);
    const move = useRectGrip(moveRect, place, space, onRectChange, floating);
    const size = useRectGrip(sizeRect, place, space, onRectChange, floating);

    const focusConsole = () => {
      if (connected) onFocusConsole();
      else panel.current?.focus();
    };
    const focusWithoutTasks = useRef(false);
    useImperativeHandle(ref, () => ({
      focusHeader: () => optionsButton.current?.focus(),
      focusConsole: () => {
        focusConsole();
        const area = consoleArea.current?.parentElement;
        if (!tasksOpen || area?.contains(area.ownerDocument.activeElement)) {
          return;
        }
        // In a very low window the open tasks hide the console.
        focusWithoutTasks.current = true;
        setTasksOpen(false);
      },
    }));
    useLayoutEffect(() => {
      if (!focusWithoutTasks.current || tasksOpen) return;
      focusWithoutTasks.current = false;
      focusConsole();
    });

    // React removes an element without a blur event, so what these hold after a
    // change is the control that had the focus and is gone.
    const heldControl = useRef<Element | null>(null);
    const heldInPanel = useRef<Element | null>(null);
    const keepControl = {
      onFocus: (event: FocusEvent) => {
        heldControl.current = event.target;
      },
      onBlur: () => {
        heldControl.current = null;
      },
    };
    useLayoutEffect(() => {
      const area = consoleArea.current;
      if (heldControl.current && !heldControl.current.isConnected) {
        heldControl.current = null;
        optionsButton.current?.focus();
      }
      if (!area) return;
      // Not the button in the panel, because the next key meant for the machine would press it.
      if (!connected && area.contains(area.ownerDocument.activeElement)) {
        panel.current?.focus();
      }
      if (connected && heldInPanel.current) {
        heldInPanel.current = null;
        onFocusConsole();
      } else if (heldInPanel.current?.isConnected === false) {
        panel.current?.focus();
      }
    });

    if (!active || !connection) return null;

    const closeOptions = () => setOptionsOpen(false);
    // The open list listens where the window stands now, so it closes first.
    const changeView = (next: LabView) => {
      closeOptions();
      onViewChange(next);
    };
    // Escape belongs to the machine everywhere else, so only these controls take it.
    const onOptionsKeyDown = (event: KeyboardEvent<HTMLElement>) => {
      if (!optionsOpen || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeOptions();
      optionsButton.current?.focus();
    };

    const canReconnect =
      connection.kind !== 'ended' &&
      (connection.kind !== 'connecting' || connection.slow === true);
    const options: LabOption[] = [];
    if (!inTab && !fillsPage) {
      options.push({
        label: 'Open in new tab',
        Icon: ExternalLink,
        run: () => onViewChange('tab'),
      });
    }
    if (onFullScreenChange) {
      options.push({
        label: fullScreen ? 'Exit full screen' : 'Full screen',
        Icon: fullScreen ? Minimize : Maximize,
        run: () => onFullScreenChange(!fullScreen),
      });
    }
    if (startedAt !== undefined) {
      options.push({
        label: clockShown ? 'Hide session clock' : 'Show session clock',
        Icon: Clock,
        run: () => setClockShown(!clockShown),
      });
    }
    if (connection.kind !== 'ended') {
      options.push({
        label: 'Reconnect',
        Icon: RefreshCw,
        run: onReconnect,
        disabled: !canReconnect,
      });
    }
    if (onPaste) {
      options.push({
        label: 'Paste',
        Icon: ClipboardPaste,
        run: onPaste,
        disabled: !connected,
      });
    }
    if (onCtrlAltDel) {
      options.push({
        label: 'Send Ctrl+Alt+Del',
        Icon: LogIn,
        run: onCtrlAltDel,
        disabled: !connected,
      });
    }
    if (onKeyboardToggle) {
      options.push({
        label: keyboardOpen
          ? 'Hide on-screen keyboard'
          : 'Show on-screen keyboard',
        Icon: Keyboard,
        run: onKeyboardToggle,
        disabled: !connected,
      });
    }

    return (
      <Box
        ref={root}
        data-full-page-lab={shownView === 'full' && !hidden ? '' : undefined}
        role="region"
        aria-label={`${active.name} console`}
        onPointerDownCapture={floating ? onRaise : undefined}
        onFocusCapture={floating ? onRaise : undefined}
        style={
          floating
            ? {
                left: place.x,
                top: place.y,
                width: place.width,
                height: place.height,
              }
            : undefined
        }
        sx={[
          {
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            overflow: 'hidden',
            backgroundColor: 'background.paper',
            color: 'text.primary',
          },
          placeStyles(shownView, stack),
        ].flat()}
      >
        <Box
          {...keepControl}
          sx={{
            ...barContainer,
            position: 'relative',
            zIndex: 2,
            flex: 'none',
          }}
        >
          <LabHeader
            title={title}
            view={shownView}
            narrow={narrow}
            fullScreen={fullScreen}
            restoresTo={restoresTo}
            onViewChange={changeView}
            onBack={onBack}
            tasks={tasks}
            tasksOpen={tasksOpen}
            onTasksToggle={() => setTasksOpen(!tasksOpen)}
            optionsButton={optionsButton}
            optionsOpen={optionsOpen}
            onOptionsToggle={() => setOptionsOpen(!optionsOpen)}
            onOptionsKeyDown={onOptionsKeyDown}
            drag={floating ? move.drag : undefined}
            onMoveKeyDown={move.onKeyDown}
          />
        </Box>
        {optionsOpen && (
          <LabOptions
            options={options}
            button={optionsButton}
            onClose={closeOptions}
            onKeyDown={onOptionsKeyDown}
          />
        )}
        <Box {...keepControl} sx={{ ...barContainer, flex: 'none' }}>
          <LabMachineBar
            machines={machines}
            activeId={active.id}
            onShowMachine={onShowMachine}
            panelId={panelId}
            onClose={inTab ? undefined : onClose}
          />
        </Box>
        {floating && (
          // Drawn in the lower corner, but before the console, which takes Tab.
          <Box
            {...keepControl}
            sx={{ position: 'absolute', right: 0, bottom: 0, zIndex: 1 }}
          >
            <LabIconButton
              label="Resize console with arrow keys"
              Icon={Grip}
              {...size.drag}
              onKeyDown={size.onKeyDown}
              sx={{
                minHeight: 32,
                color: 'text.secondary',
                cursor: 'nwse-resize',
                touchAction: 'none',
                [lowWindow]: { minHeight: 26 },
                '@media (pointer: coarse)': { minHeight: 44 },
              }}
            />
          </Box>
        )}
        <Box
          sx={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minHeight: 0,
          }}
        >
          {tasks && tasksOpen && (
            <Box
              role="region"
              aria-label="Autograders"
              // A long list scrolls, so the keyboard has to reach it.
              tabIndex={0}
              sx={{
                flex: 'none',
                maxHeight: '40%',
                [shortWindow]: { flex: 1, maxHeight: 'none' },
                overflow: 'auto',
                paddingInline: 2,
                paddingBlock: 1.5,
                borderTop: 1,
                borderColor: 'divider',
                '&:focus-visible': {
                  outline: 'var(--rc-focus-width) solid',
                  outlineColor: 'primary.main',
                  outlineOffset: -2,
                },
              }}
            >
              {tasks.list}
            </Box>
          )}
          <Box
            id={panelId}
            role="tabpanel"
            aria-labelledby={`${panelId}-tab-${machines.indexOf(active)}`}
            sx={{
              position: 'relative',
              flex: 1,
              minHeight: 0,
              // There the tasks take the place of the console, which keeps its size
              // and shows only while the learner is using it.
              ...(tasks &&
                tasksOpen && {
                  [shortWindow]: {
                    position: 'absolute',
                    inset: 0,
                    '&:not(:focus-within)': { visibility: 'hidden' },
                  },
                }),
            }}
          >
            <Box
              ref={consoleArea}
              // It keeps its size while hidden, so the display need not be fitted again.
              style={{ visibility: connected ? undefined : 'hidden' }}
              sx={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
            >
              {children}
            </Box>
            {!connected && (
              <Box
                onFocus={(event) => {
                  heldInPanel.current = event.target;
                }}
                onBlur={() => {
                  heldInPanel.current = null;
                }}
              >
                <LabStatePanel
                  machine={active}
                  panel={panel}
                  onReconnect={onReconnect}
                />
              </Box>
            )}
          </Box>
        </Box>
        <LabStateLine
          machine={active}
          clockFrom={clockShown ? startedAt : undefined}
          grip={floating}
        />
      </Box>
    );
  },
);
