import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

export interface PtyStartOptions {
  cols?: number;
  rows?: number;
}

export interface PtyStarted {
  sessionId: string;
  /** Whether an assistant has the tools of the app. A plain terminal has none to report. */
  tools?: 'ready' | 'unavailable';
  /** Why an assistant has no tools, in sentences for the author. */
  problem?: string;
}

export interface PtyDataPayload {
  sessionId: string;
  data: string;
  stream: 'stdout' | 'stderr';
}

export interface PtyExitPayload {
  sessionId: string;
  code: number | null;
  signal: string | null;
  /** The program was looked for and is not on this computer. */
  isMissing?: boolean;
}

export interface PtyErrorPayload {
  sessionId: string;
  message: string;
}

export interface PtyApi {
  start: (opts?: PtyStartOptions) => Promise<PtyStarted>;
  input: (sessionId: string, data: string) => Promise<void>;
  resize: (sessionId: string, cols: number, rows: number) => Promise<void>;
  stop: (sessionId: string) => Promise<void>;
  onData: (handler: (payload: PtyDataPayload) => void) => () => void;
  onExit: (handler: (payload: PtyExitPayload) => void) => () => void;
  onError: (handler: (payload: PtyErrorPayload) => void) => () => void;
}

declare global {
  interface Window {
    claudeApi: PtyApi;
    codexApi: PtyApi;
    terminalApi: PtyApi;
  }
}

export type SessionStatus =
  | 'starting'
  | 'running'
  | 'exited'
  | 'error'
  /** The program is not on this computer. */
  | 'missing';

export const PANEL_TRANSITION_MS = 240;

export function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v === 'true') return true;
    if (v === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

interface TerminalViewProps {
  api: PtyApi;
  visible: boolean;
  onStatusChange: (status: SessionStatus) => void;
  missingBinaryName?: string;
  /** Called with each output of the program. */
  onOutput?: () => void;
  /** Offers a new session when the tools of an assistant are missing. */
  onTryAgain?: () => void;
}

/** Whether the focus is in a field, such as the text of a slide. */
const isTyping = () =>
  !!document.activeElement?.closest(
    'input, textarea, select, [contenteditable="true"]',
  );

function writeError(term: Terminal, message: string, hint?: string): void {
  term.write('\r\n\x1b[31m ✖  \x1b[1m' + message + '\x1b[0m\r\n');
  if (hint) term.write('\x1b[90m     ' + hint + '\x1b[0m\r\n');
  term.write('\r\n');
}

export function TerminalView({
  api,
  visible,
  onStatusChange,
  missingBinaryName,
  onOutput,
  onTryAgain,
}: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const isVisible = useRef(visible);
  useLayoutEffect(() => {
    isVisible.current = visible;
  }, [visible]);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      convertEol: true,
      cursorBlink: true,
      linkHandler: {
        activate(_event, uri) {
          const question = `Do you want to navigate to ${uri}?\n\nWARNING: This link could potentially be dangerous`;
          if (window.confirm(question))
            window.open(uri, '_blank', 'noreferrer');
        },
      },
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      fontSize: 13,
      theme: { background: '#1e1e1e', foreground: '#d4d4d4' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    try {
      fit.fit();
    } catch {
      // container may be hidden at mount time
    }
    termRef.current = term;
    fitRef.current = fit;

    let disposed = false;
    // A program that cannot start can report that before its start has answered.
    let failedId: string | undefined;

    const unsubData = api.onData((p) => {
      if (p.sessionId !== sessionIdRef.current) return;
      term.write(p.data);
      onOutput?.();
    });
    const unsubExit = api.onExit((p) => {
      if (p.sessionId !== sessionIdRef.current) return;
      onStatusChange(p.isMissing ? 'missing' : 'exited');
      term.write(`\r\n\x1b[33m[process exited: ${p.code ?? '?'}]\x1b[0m\r\n`);
    });
    const unsubError = api.onError((p) => {
      if (sessionIdRef.current && p.sessionId !== sessionIdRef.current) return;
      failedId = p.sessionId;
      const isMissing =
        missingBinaryName && /ENOENT|not found|spawn/i.test(p.message);
      const message = isMissing
        ? `${missingBinaryName} could not be found`
        : p.message;
      const hint = isMissing
        ? `Make sure ${missingBinaryName} is installed and available in your PATH.`
        : undefined;
      onStatusChange(isMissing ? 'missing' : 'error');
      writeError(term, message, hint);
    });

    const onTermData = term.onData((data) => {
      const id = sessionIdRef.current;
      if (id) api.input(id, data);
    });

    const ro = new ResizeObserver(() => {
      // A width of zero would break the screen of a program that goes on.
      if (!isVisible.current) return;
      try {
        fit.fit();
        const id = sessionIdRef.current;
        if (id) api.resize(id, term.cols, term.rows);
      } catch {
        // container not yet measurable
      }
    });
    ro.observe(container);

    api
      .start({ cols: term.cols, rows: term.rows })
      .then(({ sessionId, problem = '' }) => {
        if (disposed) {
          api.stop(sessionId);
          return;
        }
        setProblem(problem);
        sessionIdRef.current = sessionId;
        if (sessionId !== failedId) onStatusChange('running');
      })
      .catch((err: unknown) => {
        if (disposed) return;
        const raw = err instanceof Error ? err.message : String(err);
        const isMissing =
          missingBinaryName && /ENOENT|not (be )?found|spawn/i.test(raw);
        const message = isMissing
          ? `${missingBinaryName} could not be found`
          : raw;
        const hint = isMissing
          ? `Make sure ${missingBinaryName} is installed and available in your PATH.`
          : undefined;
        onStatusChange(isMissing ? 'missing' : 'error');
        writeError(term, message, hint);
      });

    return () => {
      disposed = true;
      onTermData.dispose();
      unsubData();
      unsubExit();
      unsubError();
      ro.disconnect();
      // An empty ID cancels a start that has not answered yet.
      api.stop(sessionIdRef.current ?? '');
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // api/onStatusChange are stable callers; intentional one-shot init.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When this view becomes visible, refit so xterm picks up the real size.
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      const term = termRef.current;
      const fit = fitRef.current;
      if (!term || !fit) return;
      try {
        fit.fit();
        const id = sessionIdRef.current;
        if (id) api.resize(id, term.cols, term.rows);
        // The author can already be typing in the slide by now.
        if (!isTyping()) term.focus();
      } catch {
        // ignore
      }
    }, PANEL_TRANSITION_MS + 20);
    return () => clearTimeout(t);
  }, [visible, api]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {problem && (
        <div
          role="alert"
          style={{
            flex: '0 0 auto',
            padding: '6px 8px',
            marginBottom: 4,
            background: '#3a2d12',
            color: '#f0d9a8',
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          {onTryAgain && (
            <strong>The assistant cannot see your slides. </strong>
          )}
          {problem}
          {onTryAgain && (
            <Button size="small" onClick={onTryAgain} sx={stripButtonStyle}>
              Try again
            </Button>
          )}
        </div>
      )}
      <div ref={containerRef} style={{ flex: '1 1 0', minHeight: 0 }} />
    </div>
  );
}

/**
 * The Hide button of a panel. The strip it sits in is 30 pixels high and dark
 * in both modes, so the button takes neither the hover fill nor the control
 * height of the theme.
 */
export const hideButtonStyle = {
  color: '#cccccc',
  height: 28,
  minHeight: 28,
  '@media (pointer: coarse)': { minHeight: 28 },
  '&:hover': { color: '#ffffff', backgroundColor: '#3c3c3c' },
};

/** A button with text in the same strip. */
export const stripButtonStyle = {
  ...hideButtonStyle,
  minWidth: 0,
  px: 1,
  py: 0,
  fontSize: 12,
  textTransform: 'none',
  whiteSpace: 'nowrap',
};

const statusColors: Record<SessionStatus, string> = {
  starting: '#888',
  running: '#73c991',
  exited: '#d7ba7d',
  error: '#f48771',
  missing: '#f48771',
};

export function StatusDot({ status }: { status: SessionStatus }) {
  return (
    <span
      aria-hidden
      style={{
        flex: 'none',
        width: 6,
        height: 6,
        borderRadius: '50%',
        background: statusColors[status],
        marginLeft: 2,
      }}
    />
  );
}

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  label: string;
  status: SessionStatus;
}

export function TabButton({
  active,
  onClick,
  icon,
  label,
  status,
}: TabButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        background: active ? '#1e1e1e' : 'transparent',
        color: active ? '#ffffff' : '#cccccc',
        border: 'none',
        borderTop: active ? '1px solid #007acc' : '1px solid transparent',
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: 12,
        height: '100%',
      }}
    >
      {icon}
      <span>{label}</span>
      <StatusDot status={status} />
    </button>
  );
}
