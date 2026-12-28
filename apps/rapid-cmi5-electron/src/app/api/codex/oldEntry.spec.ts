import { build } from 'esbuild';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { removeOldEntry as RemoveOldEntry } from './oldEntry';
import { withoutOldEntry } from './oldEntry';

const entry = '[mcp_servers.rapidcmi5]\nurl = "http://127.0.0.1:4321/mcp"\n';
const own = '[mcp_servers.mine]\nurl = "https://example.com/mcp"\n';

describe("the app's entry in the Codex settings", () => {
  const removed = [
    ['alone', entry, ''],
    ['after own settings', `model = "one"\n\n${entry}`, 'model = "one"\n\n'],
    ['before own settings', `${entry}\n${own}`, `\n${own}`],
    ['between own settings', `${own}\n${entry}\n${own}`, `${own}\n\n${own}`],
    ['without a last line end', `${own}\n${entry.trimEnd()}`, `${own}\n`],
    [
      'with the line ends of Windows',
      `${own}\n${entry}`.replaceAll('\n', '\r\n'),
      `${own}\n`.replaceAll('\n', '\r\n'),
    ],
    ['with the name localhost', entry.replace('127.0.0.1', 'localhost'), ''],
  ];
  for (const [where, text, rest] of removed)
    test(`goes when it stands ${where}`, () => {
      expect(withoutOldEntry(text)).toBe(rest);
    });

  const kept = [
    ['nothing of the app', own],
    ['a key of the author in the entry', `${entry}tool_timeout_sec = 90\n`],
    ['a note of the author in the entry', `${entry}# mine\nenabled = true\n`],
    [
      'settings of the author for a tool',
      `${entry}\n[mcp_servers.rapidcmi5.tools.rc5_ping]\napproval_mode = "approve"\n`,
    ],
    ['a note on the header', entry.replace(']\n', '] # mine\n')],
    ['another server', entry.replace('127.0.0.1:4321', 'example.com')],
    ['a program', '[mcp_servers.rapidcmi5]\ncommand = "mine"\n'],
    ['two entries of the name', `${entry}\n${entry}`],
    [
      'another form',
      'mcp_servers.rapidcmi5 = { url = "http://127.0.0.1:1/mcp" }\n',
    ],
    ['a fault elsewhere and an own key', `model =\n${entry}enabled = true\n`],
  ];
  for (const [what, text] of kept)
    test(`stays, as every other byte does, with ${what}`, () => {
      expect(withoutOldEntry(text)).toBe(text);
    });
});

describe('the Codex settings file', () => {
  let removeOldEntry: typeof RemoveOldEntry;
  let projects: string;
  let file: string;

  // Writing a file asks Electron for the folder of the app, so the module is
  // bundled with an answer to that.
  beforeAll(async () => {
    const { outputFiles } = await build({
      entryPoints: [path.join(__dirname, 'oldEntry.ts')],
      bundle: true,
      external: ['electron'],
      format: 'cjs',
      platform: 'node',
      write: false,
    });
    const bundle = { exports: {} as typeof import('./oldEntry') };
    new Function('module', 'exports', 'require', outputFiles[0].text)(
      bundle,
      bundle.exports,
      (name: string) =>
        name === 'electron'
          ? { app: { getPath: () => projects } }
          : require(name),
    );
    removeOldEntry = bundle.exports.removeOldEntry;
  }, 60_000);

  beforeEach(() => {
    projects = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-codex-'));
    file = path.join(projects, '.codex', 'config.toml');
  });
  afterEach(() => fs.rmSync(projects, { recursive: true }));

  test('keeps the settings of the author', async () => {
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, `${own}\n${entry}`);

    await removeOldEntry(projects);

    expect(fs.readFileSync(file, 'utf8')).toBe(`${own}\n`);
    expect(fs.readdirSync(path.dirname(file))).toEqual(['config.toml']);
  });

  test('is not made when there is none', async () => {
    await removeOldEntry(projects);

    expect(fs.readdirSync(projects)).toEqual([]);
  });
});
