import {
  execFile,
  spawn,
  spawnSync,
  type ChildProcess,
  type ExecFileException,
} from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { buildPtyEnv, defaultShell, quoteForPosixShell } from '../claude/cli';

const run = promisify(execFile);
const isWindows = process.platform === 'win32';

/** How a program is asked about itself. One that takes too long can also ignore a softer signal. */
const telling = { timeout: 10_000, killSignal: 'SIGKILL' } as const;
/** How long a program may take to end before it is killed. */
const END_MS = 2_000;
/** The same while the app quits, which waits for it. */
const QUIT_MS = 500;

/** A program that the author installed. */
export interface Program {
  path: string;
  version?: string;
  env: NodeJS.ProcessEnv;
}

/**
 * The environment of a terminal of the author. A login script can say where the
 * programs are, and the app does not get that when it is started from a menu.
 */
export async function terminalEnvironment(): Promise<NodeJS.ProcessEnv> {
  const env = buildPtyEnv();
  delete env['FORCE_COLOR'];
  if (isWindows) return env;
  // A login script can print something too, so the answer stands between marks.
  const mark = '--rapidcmi5-environment--';
  const tell = `process.stdout.write('${mark}' + JSON.stringify(process.env) + '${mark}')`;
  const command = [
    'exec',
    ...[process.execPath, '-e', tell].map(quoteForPosixShell),
  ];
  try {
    const { stdout } = await run(defaultShell(), ['-lc', command.join(' ')], {
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      ...telling,
      maxBuffer: 16 * 1024 * 1024,
    });
    const told: NodeJS.ProcessEnv = JSON.parse(stdout.split(mark)[1]);
    delete told['ELECTRON_RUN_AS_NODE'];
    return told;
  } catch {
    // The error would show the environment, so only the fact is logged.
    console.error('The login shell did not tell its environment.');
    return env;
  }
}

/** Windows cannot start a script directly, so its shell does that. */
const isScript = (file: string) => /\.(cmd|bat)$/i.test(file);

/** How to start a file, which the shell of Windows does for a script. No argument may hold a quote. */
const commandOf = (file: string, args: string[]) => {
  const shell = isScript(file);
  const quote = (text: string) => (shell ? `"${text}"` : text);
  return { file: quote(file), args: args.map(quote), shell };
};

/**
 * Runs a program that tells something about itself and ends. It works in the
 * folder of the app, because Windows looks for other programs there first, and
 * the folder that the app was started in can be one that somebody else fills.
 */
function ask({ path: program, env }: Program, args: string[]) {
  const { file, args: given, shell } = commandOf(program, args);
  const cwd = path.dirname(process.execPath);
  return run(file, given, { cwd, env, shell, ...telling, windowsHide: true });
}

/** Whether a program ends with this code. What it writes is not used. */
export const endsWith = (code: number, program: Program, args: string[]) =>
  ask(program, args).then(
    () => code === 0,
    (error: ExecFileException) => error.code === code,
  );

function isProgram(file: string) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Looks for a program where a terminal finds it, and asks for its version. */
export async function findProgram(
  name: string,
  env: NodeJS.ProcessEnv,
): Promise<Program | undefined> {
  const endings = isWindows ? ['.exe', '.cmd', '.bat'] : [''];
  // A relative folder would depend on where the app was started.
  const folders = (env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((folder) => path.isAbsolute(folder));
  const file = folders
    .flatMap((folder) => endings.map((end) => path.join(folder, name + end)))
    .find(isProgram);
  if (!file) return undefined;
  const program = { path: file, env };
  try {
    const [version] =
      /\d+\.\d+\.\d+/.exec((await ask(program, ['--version'])).stdout) ?? [];
    return { ...program, version };
  } catch (error) {
    console.error(`${name} did not tell its version:`, error);
    return program;
  }
}

/** Whether a version is the same as another one or came after it. */
export function isAtLeast(version: string, minimum: string): boolean {
  const [one, other] = [version, minimum].map((text) =>
    text.split('.').map(Number),
  );
  const at = one.findIndex((part, index) => part !== other[index]);
  return at === -1 || one[at] > other[at];
}

/**
 * The names of the tool services that the author has set up in Codex. The rest
 * of the answer can hold passwords and is left out. A failure ends the start,
 * because the chat may not get those tools.
 */
export async function otherToolServices(codex: Program): Promise<string[]> {
  const { stdout } = await ask(codex, ['mcp', 'list', '--json']);
  const services: unknown = JSON.parse(stdout);
  if (!Array.isArray(services)) throw new Error('Codex gave no list.');
  return services.map(({ name }) => String(name));
}

/** The programs of the chat that run now. */
const running = new Set<ChildProcess>();

/** Starts a program for the chat. Everything that it starts can be ended with it. */
export function startProgram(
  file: string,
  args: string[],
  { cwd, env }: { cwd: string; env: NodeJS.ProcessEnv },
) {
  const command = commandOf(file, args);
  const child = spawn(command.file, command.args, {
    cwd,
    env,
    shell: command.shell,
    // Its own group, so that the programs below it are reached too.
    detached: !isWindows,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  running.add(child);
  return child;
}

/** Sends a signal to a program and all that it started, and tells whether something of it was left. */
function signal({ pid }: ChildProcess, name: NodeJS.Signals | 0): boolean {
  if (pid === undefined) return false;
  try {
    return process.kill(-pid, name);
  } catch {
    return false;
  }
}

const taskkill = path.join(
  process.env['SystemRoot'] ?? 'C:\\Windows',
  'System32',
  'taskkill.exe',
);
const killTree = ({ pid }: ChildProcess) => ['/pid', String(pid), '/T', '/F'];

/** Ends a program and all that it started. Until that is certain, the end of the app still kills it. */
export function endProgram(child: ChildProcess): void {
  if (!running.has(child)) return;
  if (isWindows) {
    // The tree is only complete while the program itself still runs.
    execFile(taskkill, killTree(child), (error) => {
      if (error) child.kill();
      running.delete(child);
    });
    return;
  }
  signal(child, 'SIGTERM');
  setTimeout(() => {
    signal(child, 'SIGKILL');
    running.delete(child);
  }, END_MS).unref();
}

/** Ends all programs of the chat when the app quits. This waits without events, because the app handles none after it. */
export function endAssistants(): void {
  const programs = [...running];
  running.clear();
  if (isWindows) {
    for (const program of programs) spawnSync(taskkill, killTree(program));
    return;
  }
  const left = programs.filter((program) => signal(program, 'SIGTERM'));
  if (!left.length) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, QUIT_MS);
  for (const program of left) signal(program, 'SIGKILL');
}
