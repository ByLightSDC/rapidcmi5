import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { expect, it } from 'vitest';

const workspace = resolve(__dirname, '../../../..');
const manifest = (folder: string) =>
  JSON.parse(readFileSync(join(workspace, folder, 'package.json'), 'utf8'));

it('gives the packages and the desktop app one version', () => {
  const { version } = manifest('packages/common');
  for (const folder of [
    'packages/ui',
    'packages/rapid-cmi5',
    'apps/rapid-cmi5-electron',
  ]) {
    expect(manifest(folder).version, folder).toBe(version);
  }
});

it('reports the version of the shared package it is shipped with', () => {
  // The folder lies inside the workspace so that the program finds its packages.
  mkdirSync(join(workspace, 'dist'), { recursive: true });
  const folder = mkdtempSync(join(workspace, 'dist/builder-version-'));
  try {
    const program = join(folder, 'main.js');
    buildSync({
      entryPoints: [join(workspace, 'apps/cmi5-builder/src/main.ts')],
      outfile: program,
      bundle: true,
      platform: 'node',
      tsconfig: join(workspace, 'tsconfig.base.json'),
      logLevel: 'silent',
    });

    const answer = execFileSync(process.execPath, [program, '--version'], {
      encoding: 'utf8',
    });

    expect(answer.trim()).toBe(manifest('packages/common').version);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);
