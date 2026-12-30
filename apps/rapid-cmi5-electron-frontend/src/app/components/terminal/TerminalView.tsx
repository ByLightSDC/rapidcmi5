import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button } from '@mui/material';
import { terminalLayout } from '@rapid-cmi5/ui';
import { Terminal, type ITheme } from '@xterm/xterm';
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
  colours?: ITheme;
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
  colours,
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
      minimumContrastRatio: 4.5,
      linkHandler: {
        activate(_event, uri) {
          const question = `Do you want to navigate to ${uri}?\n\nWARNING: This link could potentially be dangerous`;
          if (window.confirm(question))
            window.open(uri, '_blank', 'noreferrer');
        },
      },
      fontFamily: terminalLayout.fontFamily,
      fontSize: terminalLayout.fontSize,
      theme: colours ?? {
        background: terminalLayout.background,
        foreground: terminalLayout.foreground,
      },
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

  // Changing the theme must keep the running session and its scrollback.
  useEffect(() => {
    if (termRef.current && colours) termRef.current.options.theme = colours;
  }, [colours]);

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
        overflowY: 'auto',
      }}
    >
      {problem && (
        <Alert
          severity="warning"
          sx={{ flexShrink: 0, overflowWrap: 'anywhere' }}
        >
          {onTryAgain && (
            <strong>The assistant cannot see your slides. </strong>
          )}
          {problem}
          {onTryAgain && (
            <Button size="small" onClick={onTryAgain}>
              Try again
            </Button>
          )}
        </Alert>
      )}
      <div
        ref={containerRef}
        style={{
          flex: '1 1 0',
          minHeight: problem ? terminalLayout.minimumOutput : 0,
        }}
      />
    </div>
  );
}

const statusColors: Record<SessionStatus, string> = {
  starting: 'var(--rc-muted)',
  running: 'var(--rc-success)',
  exited: 'var(--rc-warning)',
  error: 'var(--rc-critical)',
  missing: 'var(--rc-critical)',
};

export function StatusDot({ status }: { status: SessionStatus }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        flex: 'none',
        width: terminalLayout.statusSize,
        height: terminalLayout.statusSize,
        borderRadius: '50%',
        background: statusColors[status],
      }}
    />
  );
}
