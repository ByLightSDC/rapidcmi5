import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  readdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const packages = ['common', 'ui', 'rapid-cmi5'].map((name) =>
  join(root, 'dist/packages', name),
);
const built = process.argv.includes('--built');
if (
  built &&
  packages.some((folder) => !existsSync(join(folder, 'package.json')))
) {
  console.error(
    'Missing package build. Run node scripts/check-package-host.mjs without --built.',
  );
  process.exit(1);
}

const host = mkdtempSync(join(tmpdir(), 'rapid-cmi5-host-'));

const controller = new AbortController();
const { signal } = controller;
let server;
let browser;

// The preview server and browser can exit the process on a signal before finally runs.
process.once('exit', () => rmSync(host, { recursive: true, force: true }));
for (const [name, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  process.on(name, () => {
    if (signal.aborted) return;
    process.exitCode = code;
    controller.abort();
    close().catch((error) => console.error(error));
  });
}

async function close() {
  await Promise.all([server?.close(), browser?.close()]);
}

async function run(command, args, cwd = host) {
  signal.throwIfAborted();
  const child = spawn(command, args, { cwd, stdio: 'inherit', signal });
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error(`${command} failed with status ${code}`);
}

try {
  // The release job has already built and verified the packages it will publish.
  if (!built)
    await run(
      process.execPath,
      [
        'node_modules/nx/bin/nx.js',
        'run-many',
        '--target=build',
        '--projects=packages/*',
        '--parallel=3',
      ],
      root,
    );
  for (const folder of packages) {
    const manifest = JSON.parse(
      readFileSync(join(folder, 'package.json'), 'utf8'),
    );
    for (const name of [
      '@testing-library/user-event',
      'webpack',
      'webpack-dev-server',
    ]) {
      if (manifest.dependencies?.[name])
        throw new Error(`${manifest.name} ships ${name}`);
    }
    await run('npm', ['pack', '--ignore-scripts', '--silent', folder]);
  }
  const archives = readdirSync(host).filter((name) => name.endsWith('.tgz'));

  const entry = join(host, 'package.json');
  writeFileSync(entry, JSON.stringify({ private: true, type: 'module' }));
  await run('npm', [
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    ...archives.map((name) => `./${name}`),
    'react@18',
    'react-dom@18',
    'vite@6.4.6',
  ]);

  // Compile the example in the installed package so the instructions stay runnable.
  const readme = readFileSync(
    join(host, 'node_modules/@rapid-cmi5/react-editor/README.md'),
    'utf8',
  );
  const example = readme.split('```tsx')[1]?.split('```')[0];
  if (!example) throw new Error('Missing editor example');
  writeFileSync(
    join(host, 'main.tsx'),
    `import React from 'react';\n${example}`,
  );
  writeFileSync(
    join(host, 'index.html'),
    '<div id="root" style="height:100vh"></div><script type="module" src="/main.tsx"></script>',
  );
  const vite = createRequire(entry)('vite');
  await run(process.execPath, [
    join(host, 'node_modules/vite/bin/vite.js'),
    'build',
  ]);
  signal.throwIfAborted();
  server = await vite.preview({
    root: host,
    preview: { host: '127.0.0.1', port: 0 },
  });
  signal.throwIfAborted();
  browser = await chromium.launch({
    handleSIGINT: false,
    handleSIGTERM: false,
    channel: 'chrome',
    chromiumSandbox: true,
  });
  signal.throwIfAborted();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => {
    console.error(error);
    errors.push(error);
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('button', { name: 'Open RapidCMI5 tutorial' }).click();
  await page
    .getByRole('textbox', { name: 'editable markdown', exact: true })
    .getByRole('heading', { name: 'The journey of a packet' })
    .waitFor();
  if (errors.length) throw new AggregateError(errors, 'Editor page errors');
  console.log('Opened the tutorial slide from the installed packages.');
} catch (error) {
  if (!signal.aborted) throw error;
} finally {
  await close();
}
