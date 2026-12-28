import type { WebContents } from 'electron';
import { startPtySession, type AssistantStart } from '../claude/cli';
import { assistantEnvironment, PASSWORD_VARIABLE } from '../mcp/toolAccess';
import { toolOptions } from './cli';

const url = 'http://127.0.0.1:4321/mcp';

test('names the address and the variable in the start options of Codex', () => {
  const options = toolOptions(url);

  expect(options).toEqual([
    '-c',
    'mcp_servers.rapidcmi5.url=http://127.0.0.1:4321/mcp',
    '-c',
    'mcp_servers.rapidcmi5.bearer_token_env_var=RAPIDCMI5_TOOLS_TOKEN',
    '-c',
    'shell_environment_policy.set.RAPIDCMI5_TOOLS_TOKEN=none',
    '-c',
    'features.shell_snapshot=false',
  ]);
  // The command interpreters of Windows change none of these characters.
  expect(options.join('')).toMatch(/^[\w.:/=-]+$/);
});

describe('a program in a panel', () => {
  const secret = 'made-up';
  const saved = { ...process.env };

  beforeEach(() => {
    process.env[PASSWORD_VARIABLE] = 'older';
    process.env['NO_PROXY'] = 'example.com';
    delete process.env['no_proxy'];
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  /** Runs some code of Node in a panel, and gives what the page is told until it ends. */
  function run(code: string, assistant?: AssistantStart) {
    return new Promise<{ text: string; errors: string[] }>((resolve) => {
      let text = '';
      const errors: string[] = [];
      const page = {
        isDestroyed: () => false,
        send(channel: string, payload: { data: string; message: string }) {
          if (channel === 'codex:data') text += payload.data;
          if (channel === 'codex:error') errors.push(payload.message);
          if (channel === 'codex:exit') resolve({ text, errors });
        },
      };
      startPtySession(
        page as unknown as WebContents,
        'codex',
        { command: process.execPath, args: ['-e', code] },
        assistant,
      );
    });
  }

  const printed = `console.log(JSON.stringify(['${PASSWORD_VARIABLE}', 'NO_PROXY', 'no_proxy'].map((name) => process.env[name] ?? null)))`;

  test('gets the password when the app gives it the tools, and calls them without a proxy', async () => {
    const { text } = await run(printed, {
      env: assistantEnvironment(secret),
      startFailure: '',
    });

    const direct = 'example.com,127.0.0.1';
    expect(JSON.parse(text)).toEqual([secret, direct, direct]);
  });

  test('gets no password otherwise, also not one of an earlier run', async () => {
    const { text } = await run(printed);

    expect(JSON.parse(text)).toEqual([null, 'example.com', null]);
  });

  const ends: [string, number, string[]][] = [
    ['says that it did not start when it ends at once', 1, ['Not started.']],
    ['says only what the shell says when it is missing', 127, []],
    ['says nothing when the author closes it', 0, []],
  ];
  for (const [what, code, errors] of ends)
    test(`the app ${what}`, async () => {
      const ended = await run(`process.exit(${code})`, {
        env: {},
        startFailure: 'Not started.',
      });

      expect(ended.errors).toEqual(errors);
    });
});
