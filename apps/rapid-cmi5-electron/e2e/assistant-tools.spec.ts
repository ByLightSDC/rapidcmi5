import { firstEditor } from './first-editor';
import { expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  enableDeveloperTools,
  runInTerminal,
  test,
  type Profile,
} from './app-profile';

// A program with the name of Codex stands in for it. It takes the address and
// the name of the variable from its start options, as Codex does, asks the tool
// service for a session and writes down what it got, but never the password.
const standIn = (report: string) => `#!${process.execPath}
const options = process.argv.join('\\n');
const [, url] = /mcp_servers\\.rapidcmi5\\.url=(.*)/.exec(options) ?? [];
const [, name] = /bearer_token_env_var=(.*)/.exec(options) ?? [];
const password = process.env[name || 'RAPIDCMI5_TOOLS_TOKEN'];
const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
  protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'stand-in', version: '1' } } });
const headers = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' };
if (password) headers.Authorization = 'Bearer ' + password;
const write = (status) => require('fs').writeFileSync(process.env.REPORT || ${JSON.stringify(report)}, JSON.stringify({
  url, status, folder: process.cwd(), hasPassword: !!password, hasNotes: require('fs').existsSync('AGENTS.md'), showsPassword: !!password && options.includes(password) }));
if (url) fetch(url, { method: 'POST', headers, body }).then((answer) => { write(answer.status); process.exit(); });
else write(null);
`;

const shellNeeded = 'The stand-in is a script of a shell.';

/** Puts the stand-in where the login shell of this profile finds it, and gives the environment for that. */
function install({ folder }: Profile) {
  const programs = path.join(folder, 'programs');
  const report = path.join(folder, 'codex.json');
  fs.mkdirSync(programs);
  fs.writeFileSync(path.join(programs, 'codex'), standIn(report), {
    mode: 0o755,
  });
  fs.writeFileSync(path.join(folder, '.profile'), `PATH="${programs}:$PATH"\n`);
  const read = (file = report) => {
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    return text ? JSON.parse(text) : null;
  };
  return {
    program: path.join(programs, 'codex'),
    read,
    env: { HOME: folder, SHELL: '/bin/bash' },
  };
}

test('Codex in AI Tools uses the tools, and the same program elsewhere does not', async ({
  profile,
}) => {
  test.skip(process.platform === 'win32', shellNeeded);
  const { program, read, env } = install(profile);
  const notes = path.join(profile.projects, 'AGENTS.md');
  fs.writeFileSync(notes, 'My own notes');
  const app = await profile.launch(env);
  const window = await firstEditor(app);

  await enableDeveloperTools(window);
  await window.getByRole('button', { name: 'AI Tools', exact: true }).click();

  await expect
    .poll(() => read())
    .toMatchObject({
      status: 200,
      folder: profile.projects,
      hasPassword: true,
      showsPassword: false,
    });
  await expect(window.getByRole('alert')).toHaveCount(0);
  expect(fs.readFileSync(notes, 'utf8')).toBe('My own notes');

  const { url } = read();
  const outside = path.join(profile.folder, 'outside.json');
  const options = [
    '-c',
    `mcp_servers.rapidcmi5.url=${url}`,
    '-c',
    'mcp_servers.rapidcmi5.bearer_token_env_var=RAPIDCMI5_TOOLS_TOKEN',
  ];
  spawnSync(program, options, {
    cwd: profile.projects,
    env: { ...process.env, REPORT: outside },
  });
  expect(read(outside)).toMatchObject({ status: 403, hasPassword: false });

  const terminal = path.join(profile.folder, 'terminal.json');
  await runInTerminal(window, [
    '/usr/bin/env',
    `REPORT=${terminal}`,
    program,
    ...options,
  ]);
  await expect
    .poll(() => read(terminal))
    .toMatchObject({ status: 403, hasPassword: false });
});

test('Claude starts in the folder of the projects, whatever else is asked for', async ({
  profile,
}) => {
  test.skip(process.platform === 'win32', shellNeeded);
  const { env } = install(profile);
  const report = path.join(profile.folder, 'claude.txt');
  fs.writeFileSync(
    path.join(profile.folder, 'programs', 'claude'),
    `#!/bin/sh\necho "claude [$*] in $PWD" > '${report}'\n`,
    { mode: 0o755 },
  );
  const other = path.join(profile.folder, 'other.txt');
  const app = await profile.launch(env);
  const window = await firstEditor(app);

  await window.evaluate(
    (options) =>
      // The preload script of the app adds this member to the page.
      (
        window as unknown as {
          claudeApi: { start(options: object): Promise<object> };
        }
      ).claudeApi.start(options),
    { command: '/usr/bin/touch', args: [other], cwd: profile.folder },
  );

  await expect
    .poll(() => (fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : ''))
    .toBe(`claude [] in ${profile.projects}\n`);
  expect(fs.existsSync(other)).toBe(false);
});

test('Codex waits until the folder of the projects is ready', async ({
  profile,
}) => {
  test.skip(process.platform === 'win32', shellNeeded);
  const { read, env } = install(profile);
  // The main process loads this first. The disk answers when the case says so.
  const answers = path.join(profile.folder, 'disk-answers');
  const slowDisk = path.join(profile.folder, 'slow-disk.cjs');
  fs.writeFileSync(
    slowDisk,
    `const { existsSync, promises } = require('fs');
const { writeFile } = promises;
promises.writeFile = async (file, ...rest) => {
  while (String(file).endsWith('AGENTS.md') && !existsSync(${JSON.stringify(answers)}))
    await new Promise((resolve) => setTimeout(resolve, 50));
  return writeFile(file, ...rest);
};`,
  );
  const app = await profile.launch(env, slowDisk);
  const window = await firstEditor(app);

  await enableDeveloperTools(window);
  await window.getByRole('button', { name: 'AI Tools', exact: true }).click();

  // The same program, started later in the same way, has the time to report twice.
  for (const name of ['first.json', 'second.json']) {
    const control = path.join(profile.folder, name);
    await runInTerminal(window, [
      '/bin/bash',
      '-lc',
      `REPORT="${control}" exec codex`,
    ]);
    await expect.poll(() => read(control)).toMatchObject({ hasNotes: false });
  }
  expect(read()).toBeNull();

  fs.writeFileSync(answers, '');
  await expect
    .poll(() => read())
    .toMatchObject({ status: 200, hasNotes: true });
});

test('starting the app changes no setting of the author', async ({
  profile,
}) => {
  const files: Record<string, string> = {
    '.mcp.json': '{"mcpServers":{"mine":{"command":"mine"}}}',
    'CLAUDE.md': 'My notes',
    '.codex/config.toml':
      '[mcp_servers.rapidcmi5]\nurl = "http://127.0.0.1:9/mcp"\n',
  };
  fs.mkdirSync(path.join(profile.projects, '.codex'));
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(profile.projects, file), text);

  await profile.launch();
  await expect
    .poll(() => fs.existsSync(path.join(profile.projects, 'AGENTS.md')))
    .toBe(true);

  for (const [file, text] of Object.entries(files))
    expect(fs.readFileSync(path.join(profile.projects, file), 'utf8')).toBe(
      text,
    );
});
