import { expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type Profile } from './app-profile';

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
  url, status, folder: process.cwd(), hasPassword: !!password, showsPassword: !!password && options.includes(password) }));
if (url) fetch(url, { method: 'POST', headers, body }).then((answer) => { write(answer.status); process.exit(); });
else write(null);
`;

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

test.skip(process.platform === 'win32', 'The stand-in is a script of a shell.');

test('Codex in AI Tools uses the tools, and the same program elsewhere does not', async ({
  profile,
}) => {
  const { program, read, env } = install(profile);
  const app = await profile.launch(env);
  const window = await app.firstWindow();

  await window.getByRole('button', { name: 'Open AI Tools' }).click();

  await expect
    .poll(() => read())
    .toMatchObject({
      status: 200,
      folder: profile.projects,
      hasPassword: true,
      showsPassword: false,
    });
  await expect(window.getByRole('alert')).toHaveCount(0);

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
  await window.evaluate(
    ([command, ...args]) =>
      (
        window as unknown as {
          terminalApi: { start(options: object): Promise<object> };
        }
      ).terminalApi.start({ command, args }),
    ['/usr/bin/env', `REPORT=${terminal}`, program, ...options],
  );
  await expect
    .poll(() => read(terminal))
    .toMatchObject({ status: 403, hasPassword: false });
});

test('starting the app changes no setting of the author', async ({
  profile,
}) => {
  const { env } = install(profile);
  const own = '[mcp_servers.mine]\nurl = "https://example.com/mcp"\n';
  const entry = '[mcp_servers.rapidcmi5]\nurl = "http://127.0.0.1:9/mcp"\n';
  const files: Record<string, string> = {
    '.mcp.json': '{"mcpServers":{"mine":{"command":"mine"}}}',
    'CLAUDE.md': 'My notes',
    '.codex/config.toml': `${own}\n${entry}\n${own.replace('mine', 'other')}`,
  };
  fs.mkdirSync(path.join(profile.projects, '.codex'));
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(profile.projects, file), text);

  await profile.launch(env);
  await expect
    .poll(() => fs.existsSync(path.join(profile.projects, 'AGENTS.md')))
    .toBe(true);

  for (const [file, text] of Object.entries(files))
    expect(fs.readFileSync(path.join(profile.projects, file), 'utf8')).toBe(
      text.replace(entry, ''),
    );
});
