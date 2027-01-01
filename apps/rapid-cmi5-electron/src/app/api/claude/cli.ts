import { randomUUID } from 'crypto';
import type { WebContents } from 'electron';
import type * as pty from 'node-pty';
import os from 'os';
import path from 'path';
import { spawn as spawnProcess, spawnSync } from 'child_process';
import fs from 'fs';
import { directCommandLine, PASSWORD_VARIABLE } from '../mcp/toolAccess';

interface Session {
  id: string;
  proc: pty.IPty;
  webContents: WebContents;
}

const sessions = new Map<string, Session>();

/** The programs that have not ended, also when their session is over. */
const programs = new Set<pty.IPty>();

/** How long programs may take to end when the app quits. */
const QUIT_MS = 2_000;

export interface StartOptions {
  cwd?: string;
  args?: string[];
  command?: string;
  cols?: number;
  rows?: number;
}

/** The options of a program that is found by its name. */
export type NamedStartOptions = Omit<StartOptions, 'command'>;

/** How an assistant is started. */
export interface AssistantStart {
  /** Given when it gets the tools of the app. */
  env?: Record<string, string>;
  /** What the author reads when the program ends at once with an error. */
  startFailure: string;
}

/** A program that fails within this time did not start. */
const START_MS = 10_000;

/** What a shell answers for a program that it cannot find. */
const NOT_FOUND = 127;

const SHELL_FAILURE =
  'The shell could not start. Check your default shell and try again.';

/** How long the shell may take to look for a program. */
const LOOK_MS = 10_000;

/** What the author reads when this computer cannot load the part that runs a program in a panel. */
const LOAD_FAILURE =
  'This computer cannot run the part of the app that opens a terminal. Everything else in the app still works.';

/** How often the starts of a window were cancelled. */
const startsCancelled = new WeakMap<WebContents, number>();

/** Cancels each start of a window that is still being prepared. */
export function cancelStarts(wc: WebContents): void {
  startsCancelled.set(wc, (startsCancelled.get(wc) ?? 0) + 1);
}

/** Stops the sessions of a window when its page is closed, reloaded or crashes. */
export function endSessionsWithPage(wc: WebContents): void {
  const leave = () => {
    cancelStarts(wc);
    stopAllSessionsForWebContents(wc);
  };
  // A move to another view of the app is not one of these events.
  wc.on('did-navigate', leave);
  wc.on('render-process-gone', leave);
  wc.on('destroyed', leave);
}

function isRunning(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

/**
 * Ends the programs when the app quits. The app cannot end before the programs
 * that it started, so one that ignores the request to end is killed. This waits
 * without events, because the app handles none after it.
 */
export function endPrograms(): void {
  // Windows ends the programs of a terminal together with it.
  if (process.platform === 'win32') return;
  for (const program of programs) program.kill();
  const left = () => [...programs].filter(({ pid }) => isRunning(pid));
  const until = Date.now() + QUIT_MS;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  while (left().length && Date.now() < until) Atomics.wait(pause, 0, 0, 20);
  for (const program of left()) program.kill('SIGKILL');
}

/** Begins a start of a window, and tells later whether it was cancelled. */
export function watchStart(wc: WebContents): () => boolean {
  const before = startsCancelled.get(wc);
  return () => wc.isDestroyed() || startsCancelled.get(wc) !== before;
}

function uniquePathEntries(entries: Array<string | undefined>): string {
  const seen = new Set<string>();
  return entries
    .filter((entry): entry is string => !!entry)
    .flatMap((entry) => entry.split(path.delimiter))
    .filter((entry) => {
      if (!entry || seen.has(entry)) return false;
      seen.add(entry);
      return true;
    })
    .join(path.delimiter);
}

function existingChildBinDirs(parentDir: string): string[] {
  try {
    return fs
      .readdirSync(parentDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(parentDir, entry.name, 'bin'))
      .filter((binDir) => fs.existsSync(binDir));
  } catch {
    return [];
  }
}

/**
 * The environment that a panel starts a program with. It holds a password only
 * when the app gives an assistant its tools, and always the one of this run.
 */
export function buildPtyEnv(
  assistantEnv: Record<string, string> = {},
): NodeJS.ProcessEnv {
  const home = os.homedir();
  const existingPath = process.env.PATH;
  const nvmNodeBins = existingChildBinDirs(
    path.join(home, '.nvm', 'versions', 'node'),
  );
  const packagedAppPathAdditions =
    process.platform === 'win32'
      ? [
          path.join(home, '.local', 'bin'),
          path.join(home, 'AppData', 'Roaming', 'npm'),
          path.join(home, 'AppData', 'Local', 'nvm'),
          path.join(home, 'AppData', 'Local', 'Volta', 'bin'),
          path.join(home, '.cargo', 'bin'),
          'C:\\nvm4w\\nodejs',
          'C:\\Program Files\\nodejs',
        ]
      : [
          ...nvmNodeBins,
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
          '/usr/sbin',
          '/sbin',
          path.join(home, '.volta/bin'),
          path.join(home, '.asdf/shims'),
          path.join(home, '.local/bin'),
          path.join(home, '.npm-global/bin'),
          path.join(home, '.yarn/bin'),
          path.join(home, '.pnpm'),
          path.join(home, '.bun/bin'),
          path.join(home, '.cargo/bin'),
        ];

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: uniquePathEntries([existingPath, ...packagedAppPathAdditions]),
    FORCE_COLOR: '1',
    TERM: 'xterm-256color',
  };
  delete env[PASSWORD_VARIABLE];
  return { ...env, ...assistantEnv };
}

export function defaultShell(): string {
  if (process.platform === 'win32') {
    return process.env.COMSPEC ?? 'cmd.exe';
  }
  return (
    process.env.SHELL || (process.platform === 'linux' ? '/bin/sh' : '/bin/zsh')
  );
}

export function quoteForPosixShell(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Asks the login shell for a program. The program can be there and still end
 * with the same code, for example when the one that runs it is missing.
 */
function checkProgram(
  shell: string,
  binaryName: string,
  env: NodeJS.ProcessEnv,
): Promise<'installed' | 'missing' | 'shellFailed'> {
  return new Promise((resolve) => {
    // A login script can itself exit with the code for a missing program.
    // Use distinct answers and no pipes that a background child can hold open.
    // The answers come from a subshell, so that Bash does not run its logout script.
    const installed = 40;
    const missing = 41;
    const lookup = spawnProcess(
      shell,
      [
        '-lc',
        `if command -v ${quoteForPosixShell(binaryName)} >/dev/null; then (exit ${installed}); else (exit ${missing}); fi`,
      ],
      { env, timeout: LOOK_MS, stdio: 'ignore' },
    );
    lookup.once('error', () => resolve('shellFailed'));
    lookup.once('exit', (code) => {
      if (code === installed) resolve('installed');
      else if (code === missing) resolve('missing');
      else resolve('shellFailed');
    });
  });
}

function shellLaunchOptions(
  binaryName: string,
  opts: NamedStartOptions,
  hasTools: boolean,
): StartOptions {
  const commandLine = [
    'exec',
    ...[
      ...(hasTools ? directCommandLine : []),
      binaryName,
      ...(opts.args ?? []),
    ].map(quoteForPosixShell),
  ].join(' ');

  return {
    ...opts,
    command: defaultShell(),
    args: ['-lc', commandLine],
  };
}

export function startClaudeSession(
  webContents: WebContents,
  opts: NamedStartOptions = {},
): { sessionId: string } {
  return startCommandSession(webContents, 'claude', 'claude', opts);
}

export function startCommandSession(
  webContents: WebContents,
  channelPrefix: string,
  binaryName: string,
  opts: NamedStartOptions = {},
  assistant?: AssistantStart,
): { sessionId: string } {
  if (process.platform === 'win32') {
    const env = buildPtyEnv();
    const result = spawnSync('where', [binaryName], { encoding: 'utf-8', env });
    if (result.status !== 0) {
      throw new Error(`${binaryName} could not be found`);
    }
    const command = result.stdout.trim().split('\n')[0].trim();
    return startPtySession(
      webContents,
      channelPrefix,
      { ...opts, command },
      assistant,
    );
  }
  const shellOpts = shellLaunchOptions(binaryName, opts, !!assistant?.env);
  return startPtySession(
    webContents,
    channelPrefix,
    shellOpts,
    assistant,
    binaryName,
  );
}

export function startPtySession(
  webContents: WebContents,
  channelPrefix: string,
  opts: StartOptions = {},
  assistant?: AssistantStart,
  /** The program that a shell looks for and runs. */
  binaryName?: string,
): { sessionId: string } {
  const id = randomUUID();
  const command = opts.command;
  if (!command) {
    throw new Error('startPtySession: opts.command is required');
  }
  const args = opts.args ?? [];
  const cwd = opts.cwd ?? process.cwd();
  const cols = opts.cols ?? 80;
  const rows = opts.rows ?? 30;
  const env = buildPtyEnv(assistant?.env);
  const startedAt = Date.now();

  const send = (suffix: string, payload: unknown) => {
    if (!webContents.isDestroyed())
      webContents.send(`${channelPrefix}:${suffix}`, payload);
  };

  let spawn: typeof pty.spawn;
  try {
    // The module is compiled for one kind of system. It is loaded here and not
    // when the app starts, so the app also starts where the module does not load.
    // The loader of Node tries again each time. The one of the bundle would give
    // an empty module after the first failure.
    const { createRequire } = process.getBuiltinModule('node:module');
    ({ spawn } = createRequire(__filename)('node-pty') as typeof pty);
  } catch (err) {
    console.error('Could not load the terminal:', err);
    setImmediate(() => send('error', { sessionId: id, message: LOAD_FAILURE }));
    return { sessionId: id };
  }

  let proc: pty.IPty;
  try {
    proc = spawn(command, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env,
      // ConPTY hangs in Electron on some Windows setups; winpty is more reliable
      ...(process.platform === 'win32' ? { useConpty: false } : {}),
    });
  } catch (err) {
    const message = binaryName
      ? SHELL_FAILURE
      : err instanceof Error
        ? err.message
        : String(err);

    setImmediate(() => {
      send('error', { sessionId: id, message });
      send('exit', { sessionId: id, code: null, signal: null });
    });
    return { sessionId: id };
  }

  proc.onData((data) => {
    send('data', { sessionId: id, data, stream: 'stdout' });
  });
  programs.add(proc);
  proc.onExit(async ({ exitCode, signal }) => {
    programs.delete(proc);
    // Nobody waits for the end of a session that was stopped.
    if (!sessions.delete(id)) return;

    const isFailedStart =
      exitCode !== 0 && !signal && Date.now() - startedAt < START_MS;
    const program =
      binaryName && (exitCode === NOT_FOUND || isFailedStart)
        ? await checkProgram(command, binaryName, env)
        : undefined;
    const isMissing = exitCode === NOT_FOUND && program === 'missing';
    if (program === 'shellFailed')
      send('error', { sessionId: id, message: SHELL_FAILURE });
    else if (assistant && isFailedStart && !isMissing)
      send('error', { sessionId: id, message: assistant.startFailure });
    send('exit', {
      sessionId: id,
      code: exitCode,
      signal: signal == null ? null : String(signal),
      isMissing,
    });
  });

  sessions.set(id, { id, proc, webContents });
  return { sessionId: id };
}

export function inputToSession(sessionId: string, data: string): void {
  const s = sessions.get(sessionId);
  if (!s) {
    return;
  }
  try {
    s.proc.write(data);
  } catch (err) {
    // Input for a process that has already exited is dropped.
  }
}

export function resizeSession(
  sessionId: string,
  cols: number,
  rows: number,
): void {
  const s = sessions.get(sessionId);
  if (!s) {
    return;
  }
  try {
    s.proc.resize(Math.max(1, cols | 0), Math.max(1, rows | 0));
  } catch (err) {
    // A process that has already exited does not need to be resized.
  }
}

export function stopSession(sessionId: string): void {
  const s = sessions.get(sessionId);
  if (!s) {
    return;
  }
  try {
    s.proc.kill();
  } catch (err) {
    // The process may have already exited, and the session is removed either way.
  }
  sessions.delete(sessionId);
}

export function stopAllSessionsForWebContents(wc: WebContents): void {
  for (const [id, s] of sessions) {
    if (s.webContents === wc) {
      try {
        s.proc.kill();
      } catch (err) {
        // The process may have already exited, and the session is removed either way.
      }
      sessions.delete(id);
    }
  }
}
