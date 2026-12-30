import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import ConsolePopup, {
  type ConsoleCommands,
  type ConsoleStatus,
} from '../console/ConsolePopup';
import type { OpenConsole } from '../console/ConsoleContext';
import type { LabConnection } from './labTypes';

const tries = 3;
const secondsToRetry = 10;
const slowAfter = 20_000;

// The popup finds its own elements by this number, so no two may share one.
let sessions = 0;
const nextSession = () => {
  sessions += 1;
  return sessions;
};

export interface LabConsoleState {
  connection: LabConnection;
  keyboardOpen: boolean;
}

export interface LabConsoleHandle extends ConsoleCommands {
  reconnect(): void;
}

interface LabConsoleProps {
  console: OpenConsole;
  shown: boolean;
  /** The element that holds the picture in whatever window it is shown. */
  host: HTMLElement;
  /** The lab is stopped or being deleted. */
  isOver: boolean;
  onState: (id: string, state: LabConsoleState) => void;
  /** The learner leaves the console by keyboard. */
  onLeave: (id: string) => void;
}

/**
 * One open console and its connection. It always draws into the same element, so
 * a change of the window never makes a new connection. Only a new session does.
 */
export const LabConsole = forwardRef<LabConsoleHandle, LabConsoleProps>(
  function LabConsole(
    { console: open, shown, host, isOver, onState, onLeave },
    ref,
  ) {
    const { id, popup } = open;
    const [session, setSession] = useState(nextSession);
    const [state, setState] = useState<LabConnection>({ kind: 'connecting' });
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const triesMade = useRef(0);
    const commands = useRef<ConsoleCommands>(null);

    // Only a console that dropped has ended. One that still works is left alone.
    const connection = useMemo<LabConnection>(
      () => (state.kind === 'lost' && isOver ? { kind: 'ended' } : state),
      [state, isOver],
    );

    const connect = () => {
      setSession(nextSession());
      setState({ kind: 'connecting' });
      setKeyboardOpen(false);
    };

    const onStatus = (status: ConsoleStatus) => {
      if (status === 'connected') {
        setState({ kind: 'connected' });
        return;
      }
      if (status === 'ended') {
        setState({ kind: 'lost' });
        return;
      }
      const reason = status.error;
      if (status.isRefused || triesMade.current >= tries) {
        setState({ kind: 'lost', reason });
        return;
      }
      triesMade.current += 1;
      setState({
        kind: 'lost',
        reason,
        retry: {
          attempt: triesMade.current,
          of: tries,
          seconds: secondsToRetry,
        },
      });
    };

    useEffect(() => {
      if (state.kind === 'connecting' && !state.slow) {
        const timer = setTimeout(
          () => setState({ kind: 'connecting', slow: true }),
          slowAfter,
        );
        return () => clearTimeout(timer);
      }
      if (state.kind !== 'lost' || !state.retry || isOver) return undefined;
      const { retry } = state;
      const timer = setTimeout(() => {
        if (retry.seconds === 1) connect();
        else
          setState({
            ...state,
            retry: { ...retry, seconds: retry.seconds - 1 },
          });
      }, 1000);
      return () => clearTimeout(timer);
    }, [state, isOver]);

    useLayoutEffect(() => {
      onState(id, { connection, keyboardOpen });
    }, [id, connection, keyboardOpen, onState]);

    useEffect(() => {
      const observer = new ResizeObserver(([{ contentRect }]) => {
        const { width, height } = contentRect;
        setSize({ width, height });
      });
      observer.observe(host);
      return () => observer.disconnect();
    }, [host]);

    useEffect(() => {
      const leave = (event: KeyboardEvent) => {
        if (!event.ctrlKey || !event.altKey || !event.shiftKey) return;
        // Many layouts type with AltGr, which reports itself as Ctrl and Alt.
        if (event.getModifierState('AltGraph')) return;
        event.preventDefault();
        event.stopPropagation();
        commands.current?.releaseKeys();
        onLeave(id);
      };
      // The display of the machine stops every key, so this one is read before it.
      host.addEventListener('keydown', leave, true);
      return () => host.removeEventListener('keydown', leave, true);
    }, [host, id, onLeave]);

    // A window uses this while React still puts a change on the page, so it
    // stays the same for as long as the console is open.
    useImperativeHandle(
      ref,
      () => ({
        focus: () => commands.current?.focus(),
        releaseKeys: () => commands.current?.releaseKeys(),
        paste: () => commands.current?.paste(),
        ctrlAltDel: () => commands.current?.ctrlAltDel(),
        toggleKeyboard: () => {
          commands.current?.toggleKeyboard();
          setKeyboardOpen((open) => !open);
        },
        reconnect: () => {
          triesMade.current = 0;
          connect();
        },
      }),
      [],
    );

    return createPortal(
      <ConsolePopup
        key={session}
        {...popup}
        windowNumber={session}
        frame={{
          ...(shown ? size : { width: 0, height: 0 }),
          onStatus,
          commands,
        }}
      />,
      host,
    );
  },
);
