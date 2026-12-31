import type { WebContents } from 'electron';
import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTimeout } from 'timers/promises';
import {
  cancelStarts,
  endPrograms,
  endSessionsWithPage,
  startCommandSession,
  startPtySession,
  watchStart,
  type AssistantStart,
} from '../claude/cli';
import { assistantEnvironment, PASSWORD_VARIABLE } from '../mcp/toolAccess';
import { startCodexSession, toolOptions } from './cli';

const url = 'http://127.0.0.1:4321/mcp';

test('names the address and the variable in the start options of Codex', () => {
  const options = toolOptions(url);

  expect(options).toEqual([
    '-c',
    'mcp_servers.rapidcmi5.url=http://127.0.0.1:4321/mcp',
    '-c',
    'mcp_servers.rapidcmi5.bearer_token_env_var=RAPIDCMI5_TOOLS_TOKEN',
    '-c',
    'features.shell_snapshot=false',
    '-c',
    'mcp_servers.rapidcmi5.tools.rc5_update_current_slide.approval_mode=approve',
  ]);
  // The command interpreters of Windows change none of these characters.
  expect(options.join('')).toMatch(/^[\w.:/=-]+$/);
});

function isRunning(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

describe('a program in a panel', () => {
  const secret = 'made-up';
  const failure = { startFailure: 'Not started.' };
  const saved = { ...process.env };

  beforeEach(() => {
    process.env[PASSWORD_VARIABLE] = 'older';
    process.env['NO_PROXY'] = 'example.com';
    delete process.env['no_proxy'];
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  /** Starts a program in a panel, and gives what the page is told until it ends. */
  function follow(start: (page: WebContents) => unknown) {
    return new Promise<{
      text: string;
      errors: string[];
      isMissing?: boolean;
    }>((resolve) => {
      let text = '';
      const errors: string[] = [];
      const page = {
        isDestroyed: () => false,
        send(
          channel: string,
          payload: { data: string; message: string; isMissing?: boolean },
        ) {
          if (channel === 'codex:data') text += payload.data;
          if (channel === 'codex:error') errors.push(payload.message);
          if (channel === 'codex:exit')
            resolve({ text, errors, isMissing: payload.isMissing });
        },
      };
      // A session uses only these two members of the page.
      start(page as unknown as WebContents);
    });
  }

  /** Runs some code of Node in a panel. */
  const run = (code: string, assistant?: AssistantStart) =>
    follow((page) =>
      startPtySession(
        page,
        'codex',
        { command: process.execPath, args: ['-e', code] },
        assistant,
      ),
    );

  const printed = `console.log(JSON.stringify(['${PASSWORD_VARIABLE}', 'NO_PROXY', 'no_proxy'].map((name) => process.env[name] ?? null)))`;

  test('gets the password when the app gives it the tools, and calls them without a proxy', async () => {
    const { text } = await run(printed, {
      env: assistantEnvironment(secret),
      startFailure: '',
    });

    const direct = 'example.com,127.0.0.1';
    expect(JSON.parse(text)).toEqual([secret, direct, direct]);
  });

  /** Puts a program in place of Codex, which a login shell then finds first. */
  function installCodex(code: string, profile = '') {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-login-'));
    homes.push(home);
    fs.writeFileSync(
      path.join(home, 'codex'),
      `#!${process.execPath}\n${code}`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(home, '.profile'),
      `export PATH="${home}:$PATH" ${profile}\n`,
    );
    Object.assign(process.env, { HOME: home, SHELL: '/bin/bash' });
  }
  const homes: string[] = [];
  afterEach(() => {
    for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true });
  });

  if (process.platform === 'linux') {
    test('reports an early program failure while a profile child still has stdout', async () => {
      installCodex('process.exit(2)', '\nsleep 4 &');
      const ended = await Promise.race([
        follow((page) =>
          startCommandSession(page, 'codex', 'codex', {}, failure),
        ),
        setTimeout(2500, 'still waiting', { ref: false }),
      ]);
      expect(ended).toMatchObject({
        isMissing: false,
        errors: [failure.startFailure],
      });
    });

    test('finds a missing program when no login shell is configured', async () => {
      delete process.env.SHELL;
      const ended = await follow((page) =>
        startCommandSession(page, 'codex', 'rc5-made-up-program', {}, failure),
      );
      expect(ended).toMatchObject({ isMissing: true, errors: [] });
    });

    test.each(['missing', 'broken'])(
      'reports a %s shell separately from a missing program',
      async (shell) => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-shell-'));
        homes.push(home);
        // A failed login can give the same exit code as a missing program.
        fs.writeFileSync(path.join(home, 'broken'), '#!/bin/sh\nexit 127\n', {
          mode: 0o755,
        });
        process.env.SHELL = path.join(home, shell);
        const ended = await follow((page) =>
          startCommandSession(
            page,
            'codex',
            'rc5-made-up-program',
            {},
            failure,
          ),
        );
        expect(ended).toMatchObject({
          isMissing: false,
          errors: [
            'The shell could not start. Check your default shell and try again.',
          ],
        });
      },
    );
  }

  // Windows starts Codex without a login shell.
  if (process.platform !== 'win32') {
    test('calls the tools without a proxy when the login profile sets one', async () => {
      installCodex(
        printed,
        'HTTP_PROXY=http://proxy.example.com NO_PROXY=localhost\nunset no_proxy',
      );

      const { text } = await follow((page) =>
        startCodexSession(page, {}, { url, env: assistantEnvironment(secret) }),
      );

      expect(JSON.parse(text)).toEqual([
        secret,
        'localhost,127.0.0.1',
        '127.0.0.1',
      ]);
    });

    const tools = { url, env: assistantEnvironment(secret) };
    for (const [what, given, more] of [
      ['with', tools, toolOptions(url)],
      ['without', undefined, []],
    ] as const)
      test(`Codex starts read-only and cannot ask for more ${what} the tools`, async () => {
        installCodex('console.log(JSON.stringify(process.argv.slice(2)))');

        const { text } = await follow((page) =>
          startCodexSession(page, {}, given),
        );

        expect(JSON.parse(text)).toEqual([
          '-s',
          'read-only',
          '-a',
          'never',
          // With this setting Codex does all its work in the program that End stops.
          '-c',
          'shell_environment_policy.set.RAPIDCMI5_TOOLS_TOKEN=none',
          ...more,
        ]);
      });

    test('is called missing when no shell finds it', async () => {
      const ended = await follow((page) =>
        startCommandSession(page, 'codex', 'rc5-made-up-program', {}, failure),
      );

      expect(ended).toMatchObject({ isMissing: true, errors: [] });
    });

    test('is not called missing when it is there and ends with the same code', async () => {
      installCodex('console.log("no such interpreter"); process.exit(127)');

      const ended = await follow((page) =>
        startCommandSession(page, 'codex', 'codex', {}, failure),
      );

      expect(ended).toMatchObject({
        isMissing: false,
        errors: [failure.startFailure],
      });
      expect(ended.text).toContain('no such interpreter');
    });
  }

  test('a start that is cancelled stays cancelled when the next one begins', () => {
    const page = { isDestroyed: () => false } as unknown as WebContents;
    const isFirstCancelled = watchStart(page);
    expect(isFirstCancelled()).toBe(false);

    cancelStarts(page);

    const isNextCancelled = watchStart(page);
    expect([isFirstCancelled(), isNextCancelled()]).toEqual([true, false]);
  });

  for (const event of ['did-navigate', 'render-process-gone', 'destroyed'])
    test(`ends when its page is gone after ${event}`, async () => {
      const events = new EventEmitter();
      let isCancelled = () => false;
      const pid = await new Promise<number>((resolve) => {
        const page = Object.assign(events, {
          isDestroyed: () => false,
          send(channel: string, payload: { data: string }) {
            if (channel === 'codex:data') resolve(Number(payload.data));
          },
        }) as unknown as WebContents;
        endSessionsWithPage(page);
        isCancelled = watchStart(page);
        startPtySession(page, 'codex', {
          command: process.execPath,
          args: [
            '-e',
            'console.log(String(process.pid)); setInterval(() => {}, 1000)',
          ],
        });
      });
      expect(pid).toBeGreaterThan(0);
      // A move to another view of the app does not reload the page.
      events.emit('did-navigate-in-page');
      expect(isCancelled()).toBe(false);
      expect(isRunning(pid)).toBe(true);

      events.emit(event);

      expect(isCancelled()).toBe(true);
      while (isRunning(pid)) await setTimeout(20);
    });

  test('ends when the app quits, also if it ignores the request to end', async () => {
    const pids = await Promise.all(
      ['', "process.on('SIGHUP', () => {});"].map(
        (ignore) =>
          new Promise<number>((resolve) => {
            const page = {
              isDestroyed: () => false,
              send(channel: string, payload: { data: string }) {
                if (channel === 'codex:data') resolve(Number(payload.data));
              },
            } as unknown as WebContents;
            startPtySession(page, 'codex', {
              command: process.execPath,
              args: [
                '-e',
                `${ignore} setInterval(() => {}, 1000); console.log(String(process.pid))`,
              ],
            });
          }),
      ),
    );
    expect(pids.map(isRunning)).toEqual([true, true]);

    endPrograms();

    while (pids.some(isRunning)) await setTimeout(20);
  });

  test('gets no password otherwise, also not one of an earlier run', async () => {
    const { text } = await run(printed);

    expect(JSON.parse(text)).toEqual([null, 'example.com', null]);
  });

  const ends: [string, number, string[]][] = [
    ['says that it did not start when it ends at once', 1, ['Not started.']],
    ['says nothing when the author closes it', 0, []],
  ];
  for (const [what, code, errors] of ends)
    test(`the app ${what}`, async () => {
      const ended = await run(`process.exit(${code})`, failure);

      expect(ended.errors).toEqual(errors);
    });
});
