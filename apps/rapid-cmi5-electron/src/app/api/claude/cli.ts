import { randomUUID } from 'crypto';
import { app, type WebContents } from 'electron';
import * as pty from 'node-pty';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import fs from 'fs';
import { directCommandLine, PASSWORD_VARIABLE } from '../mcp/toolAccess';

interface Session {
  id: string;
  proc: pty.IPty;
  webContents: WebContents;
}

const sessions = new Map<string, Session>();

export interface StartOptions {
  cwd?: string;
  args?: string[];
  command?: string;
  cols?: number;
  rows?: number;
}

/** The options of a program that is found by its name. */
export type NamedStartOptions = Omit<StartOptions, 'command'>;

/** How an assistant is started that the app gives its tools. */
export interface AssistantStart {
  env: Record<string, string>;
  /** What the author reads when the program ends at once with an error. */
  startFailure: string;
}

/** A program that fails within this time did not start. */
const START_MS = 10_000;

/** What a shell answers for a program that is not installed. */
const NOT_INSTALLED = 127;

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
function buildPtyEnv(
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

function defaultShell(): string {
  if (process.platform === 'win32') {
    return process.env.COMSPEC ?? 'cmd.exe';
  }
  return process.env.SHELL ?? '/bin/zsh';
}

function quoteForPosixShell(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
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
  const shellOpts = shellLaunchOptions(binaryName, opts, !!assistant);
  return startPtySession(webContents, channelPrefix, shellOpts, assistant);
}

export function startPtySession(
  webContents: WebContents,
  channelPrefix: string,
  opts: StartOptions = {},
  assistant?: AssistantStart,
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

  let proc: pty.IPty;
  try {
    proc = pty.spawn(command, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env,
      // ConPTY hangs in Electron on some Windows setups; winpty is more reliable
      ...(process.platform === 'win32' ? { useConpty: false } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    setImmediate(() => {
      send('error', { sessionId: id, message });
      send('exit', { sessionId: id, code: null, signal: null });
    });
    return { sessionId: id };
  }

  proc.onData((data) => {
    send('data', { sessionId: id, data, stream: 'stdout' });
  });
  proc.onExit(({ exitCode, signal }) => {
    sessions.delete(id);

    const isFailedStart =
      exitCode !== 0 &&
      exitCode !== NOT_INSTALLED &&
      !signal &&
      Date.now() - startedAt < START_MS;
    if (assistant && isFailedStart)
      send('error', { sessionId: id, message: assistant.startFailure });
    send('exit', {
      sessionId: id,
      code: exitCode,
      signal: signal == null ? null : String(signal),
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
