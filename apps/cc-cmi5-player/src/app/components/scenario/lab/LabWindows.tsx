import {
  Component,
  createRef,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import useMediaQuery from '@mui/material/useMediaQuery';
import { learnerLayout, useToaster } from '@rapid-cmi5/ui';
import { logger } from '../../../debug';
import { ConsoleContext, type OpenConsole } from '../console/ConsoleContext';
import { consolePageAddress } from '../console/ConsolePopup';
import {
  LabConsole,
  type LabConsoleHandle,
  type LabConsoleState,
} from './LabConsole';
import { LabDockContext, LabTasksContext, mainWindow as main } from './LabDock';
import { LabWindow, type LabPart, type LabWindowHandle } from './LabWindow';
import type { LabMachine, LabRect, LabView } from './labTypes';
import { useLab } from './useLab';

const starting: LabConsoleState = {
  connection: { kind: 'connecting' },
  keyboardOpen: false,
};

/** What gets the focus once the windows stand where they belong. */
type FocusNext =
  | { on: 'console'; id: string }
  | { on: 'button'; id: string; label: string }
  | { on: 'lesson'; id: string };

/** Goes to the button that opened the console, or else to the slide. */
function focusLesson(id: string) {
  const button = document.querySelector<HTMLElement>(
    `[data-console-id="${CSS.escape(id)}"]`,
  );
  button?.focus();
  if (!button || document.activeElement !== button) {
    document.getElementById('main-content')?.focus();
  }
}

/** Keeps the lesson when the lab windows fail. Opening a console tries again. */
class LabBoundary extends Component<PropsWithChildren<{ request: number }>> {
  override state: { failed: boolean; request: number } = {
    failed: false,
    request: this.props.request,
  };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    { request }: { request: number },
    before: { request: number },
  ) {
    return request === before.request ? null : { failed: false, request };
  }

  override componentDidCatch() {
    logger.error('The lab windows failed');
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Every open console of the lesson, in the windows the learner puts them in. */
export function LabWindows() {
  const { shown } = useContext(ConsoleContext);
  return (
    <LabBoundary request={shown.count}>
      <OpenWindows />
    </LabBoundary>
  );
}

function OpenWindows() {
  const { consoles, shown, removeConsoleWindow, setWindows } =
    useContext(ConsoleContext);
  const { slot, setWanted, setCovered, hidden, setHidden } =
    useContext(LabDockContext);
  const labOf = useLab();
  const tasksOf = useContext(LabTasksContext);
  const displayToaster = useToaster();

  const [states, setStates] = useState<Record<string, LabConsoleState>>({});
  const [rects, setRects] = useState<Record<string, LabRect>>({});
  /**
   * The floating consoles, the one in front last. The docked window stands among
   * them once a request brought it to the front.
   */
  const [floating, setFloating] = useState<string[]>([]);
  const [mainId, setMainId] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [fullScreen, setFullScreen] = useState<string | null>(null);
  const show = (key: string) =>
    setHidden((before) =>
      before.includes(key) ? before.filter((one) => one !== key) : before,
    );
  const focusNext = useRef<FocusNext | null>(null);
  const frames = useRef(new Map<string, LabWindowHandle>());

  const isSmall = useMediaQuery(learnerLayout.compactWindow, { noSsr: true });
  // Full screen changes the width of the page. The windows wait for its end,
  // because moving the one that fills the screen would end it.
  const [narrow, setNarrow] = useState(isSmall);
  const [parts] = useState(() => new Map<string, LabPart>());
  useLayoutEffect(() => {
    // Set while drawing, React would miss the next change of the media query.
    if (fullScreen === null) setNarrow(isSmall);
    if (!isSmall) return;
    // The one window goes on with the console that the learner is using. With
    // none in use, a lesson that was asked for stays in sight.
    parts.forEach(({ host }, id) => {
      if (!host.contains(document.activeElement)) return;
      setMainId(id);
    });
  }, [fullScreen, isSmall, parts]);
  const partOf = (id: string) => {
    const part = parts.get(id) ?? {
      host: document.createElement('div'),
      held: null,
      handle: createRef<LabConsoleHandle>(),
      startedAt: Date.now(),
    };
    part.host.style.height = '100%';
    parts.set(id, part);
    return part;
  };

  // The drawer combines the visible windows without changing where they belong.
  const home = (id: string) => (floating.includes(id) ? id : main);
  const floats = (id: string) => !narrow && floating.includes(id);
  const inMain = consoles.filter(({ id }) =>
    narrow ? !hidden.includes(home(id)) : !floats(id),
  );
  const mainShown = inMain.find(({ id }) => id === mainId) ?? inMain[0];
  const windowOf = (id: string) => (floats(id) ? id : main);
  const windows = [
    ...(mainShown
      ? [
          {
            key: main,
            active: mainShown,
            holds: inMain,
            stack: floating.indexOf(main),
          },
        ]
      : []),
    ...consoles
      .filter(({ id }) => floats(id))
      .map((one) => ({
        key: one.id,
        active: one,
        holds: [one],
        stack: floating.indexOf(one.id),
      })),
  ];

  /** The window that covers the lesson, if one does. */
  const filling = fullScreen ?? (narrow ? main : expanded);
  const covering = windows.some(({ key }) => key === filling) ? filling : null;
  const isHidden = (key: string) =>
    covering === null ? narrow || hidden.includes(key) : covering !== key;
  const wanted = !narrow && inMain.length > 0;
  /** The learner can hide the place beside the slide. Its consoles stay connected. */
  const isAway = (key: string) =>
    key === main && wanted && expanded !== main && slot === null;
  // Floating windows can lie over all the others, so only the one in front counts.
  const visible = windows.filter(({ key }) => !isAway(key) && !isHidden(key));
  const front = Math.max(...visible.map(({ stack }) => stack));

  useLayoutEffect(() => {
    setWanted(wanted);
    return () => setWanted(false);
  }, [wanted, setWanted]);

  useLayoutEffect(() => () => setHidden([]), [setHidden]);

  // The end of this effect also runs when the windows fail or go away.
  const isCovered = covering !== null;
  useLayoutEffect(() => {
    setCovered(isCovered);
    return () => setCovered(false);
    // A new place beside the slide brings a new divider, which is covered too.
  }, [isCovered, setCovered, slot]);

  // Only a new request shows a console. Later moves are the learner's own.
  const answered = useRef(0);
  const requestedWindow = windowOf(shown.id);
  useLayoutEffect(() => {
    const { id, count } = shown;
    if (count === answered.current) return;
    answered.current = count;
    const requestedHome = home(id);
    show(requestedHome);
    if (requestedWindow === main) setMainId(id);
    raise(requestedHome);
    setExpanded((key) => (key === id || key === requestedWindow ? key : null));
    focusNext.current = { on: 'console', id };
  }, [floating, requestedWindow, setHidden, shown]);

  // Split screen restores hidden windows without requesting a particular console.
  const previousHidden = useRef(hidden);
  useLayoutEffect(() => {
    const before = previousHidden.current;
    previousHidden.current = hidden;
    if (before.length && !hidden.length && !focusNext.current) {
      const restored = narrow
        ? mainShown
        : windows.find(({ key }) => key === before[before.length - 1])?.active;
      if (restored) focusNext.current = { on: 'console', id: restored.id };
    }
    const next = focusNext.current;
    if (!next) return;
    if (next.on === 'lesson') {
      const restore = () => {
        focusNext.current = null;
        focusLesson(next.id);
      };
      // The browser keeps the lesson out of reach until the last full screen window leaves.
      if (document.fullscreenElement) {
        document.addEventListener('fullscreenchange', restore, { once: true });
        return () => document.removeEventListener('fullscreenchange', restore);
      }
      restore();
      return;
    }
    // The window may still show another console. The next drawing shows this one.
    if (
      next.on === 'console' &&
      !windows.some(({ active }) => active.id === next.id)
    ) {
      return;
    }
    const frame = frames.current.get(windowOf(next.id));
    // The place beside the slide can come a moment later than the window.
    if (!frame?.host.isConnected) return;
    focusNext.current = null;
    if (next.on === 'console') {
      frame.focusConsole();
      return;
    }
    const button = frame.host.querySelector<HTMLElement>(
      `[aria-label="${next.label}"]`,
    );
    if (button) return button.focus();
    return frame.focusHeader();
  });

  const onState = useCallback(
    (id: string, state: LabConsoleState) =>
      setStates((before) => ({ ...before, [id]: state })),
    [],
  );

  const raise = (key: string) =>
    setFloating((before) =>
      before[before.length - 1] === key ||
      (key !== main && !before.includes(key))
        ? before
        : [...before.filter((one) => one !== key), key],
    );

  /** Shows the next console of the main window before this one leaves it. */
  const leaveMain = (id: string) => {
    if (id !== mainShown?.id) return;
    const at = inMain.findIndex((one) => one.id === id);
    if (at < 0) return;
    setMainId((inMain[at + 1] ?? inMain[at - 1])?.id ?? '');
  };

  const close = (id: string) => {
    // A window that goes on leads the focus itself.
    if (windowOf(id) !== main || inMain.length === 1) {
      focusNext.current = { on: 'lesson', id };
      setExpanded((key) => (key === windowOf(id) ? null : key));
      setFullScreen((key) => (key === windowOf(id) ? null : key));
    }
    leaveMain(id);
    setFloating((before) => before.filter((one) => one !== id));
    show(id);
    parts.delete(id);
    setStates(({ [id]: _closed, ...others }) => others);
    removeConsoleWindow(id);
  };

  useLayoutEffect(() => {
    setWindows({
      connected: consoles
        .filter(({ id }) => states[id]?.connection.kind === 'connected')
        .map(({ id }) => id),
      inSight: visible
        .filter(({ stack }) => covering !== null || stack === front)
        .map(({ active }) => active.id),
      close: (id) => {
        close(id);
        // The learner is in the lesson and stays there, also when a window goes on.
        focusNext.current = { on: 'lesson', id };
      },
    });
  });
  useLayoutEffect(
    () => () => setWindows({ inSight: [], connected: [] }),
    [setWindows],
  );

  const openTab = ({ id, popup }: OpenConsole) => {
    // This runs in the click itself, or the browser blocks the new tab.
    if (window.open(consolePageAddress(popup))) {
      close(id);
      return;
    }
    displayToaster({
      message: 'Your browser blocked the new tab. The console is still here.',
      severity: 'warning',
    });
  };

  const changeView = (key: string, one: OpenConsole, view: LabView) => {
    const { id } = one;
    if (view === 'tab') {
      openTab(one);
      return;
    }
    if (view === 'full') {
      setExpanded(key);
      return;
    }
    setExpanded(null);
    if (view === 'floating' && key === main) {
      leaveMain(id);
      setFloating((before) => [...before, id]);
      focusNext.current = { on: 'button', id, label: 'Dock console' };
    }
    if (view === 'docked' && key !== main) {
      setFloating((before) => before.filter((other) => other !== id));
      setMainId(id);
      show(main);
      focusNext.current = { on: 'button', id, label: 'Float console' };
    }
  };

  const machineOf = ({
    id,
    name,
    kind,
    protocol,
  }: OpenConsole): LabMachine => ({
    id,
    name,
    kind,
    protocol: protocol ?? undefined,
    connection: (states[id] ?? starting).connection,
  });

  const leave = useRef<(id: string) => void>(() => undefined);
  useLayoutEffect(() => {
    leave.current = (id) => frames.current.get(windowOf(id))?.focusHeader();
  });
  const onLeave = useCallback((id: string) => leave.current(id), []);

  return (
    <>
      {windows.map(({ key, active, holds, stack }) => {
        const floatsNow = key !== main;
        const fills = expanded === key;
        return (
          <LabWindow
            key={key}
            ref={(handle) => {
              if (handle) frames.current.set(key, handle);
              else frames.current.delete(key);
            }}
            place={floatsNow || narrow || fills ? document.body : slot}
            hidden={isHidden(key) || isAway(key)}
            title={labOf(active.scenarioId).name}
            tasks={tasksOf(active.scenarioId)}
            machines={holds.map(machineOf)}
            activeId={active.id}
            onShowMachine={setMainId}
            view={fills ? 'full' : floatsNow ? 'floating' : 'docked'}
            restoresTo={floatsNow ? 'floating' : 'docked'}
            onViewChange={(view) => changeView(key, active, view)}
            narrow={narrow}
            onBack={() => {
              setExpanded(null);
              if (narrow)
                setHidden([...new Set(consoles.map(({ id }) => home(id)))]);
              else setHidden((before) => [...before, key]);
              focusNext.current = { on: 'lesson', id: active.id };
            }}
            onClose={close}
            fullScreen={fullScreen === key}
            onFullScreenChange={(on) =>
              setFullScreen((now) => (on ? key : now === key ? null : now))
            }
            rect={rects[active.id]}
            onRectChange={(rect) =>
              setRects((before) => ({ ...before, [active.id]: rect }))
            }
            stack={stack}
            onRaise={floatsNow ? () => raise(key) : undefined}
            keyboardOpen={(states[active.id] ?? starting).keyboardOpen}
            parts={holds.map(({ id }) => ({ id, part: partOf(id) }))}
          />
        );
      })}
      {consoles.map((one) => {
        const part = partOf(one.id);
        return (
          <LabConsole
            key={one.id}
            ref={part.handle}
            console={one}
            shown={visible.some(({ active }) => active.id === one.id)}
            host={part.host}
            isOver={labOf(one.scenarioId).isOver}
            onState={onState}
            onLeave={onLeave}
          />
        );
      })}
    </>
  );
}
