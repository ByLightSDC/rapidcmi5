import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CopyAssetsHandler } from '@nx/js/src/utils/assets/copy-assets-handler';
import { expect, it } from 'vitest';

const workspace = resolve(__dirname, '../../../../..');

it.each(['common', 'rapid-cmi5', 'ui'])(
  'ships the project licence in the %s npm archive',
  (name) => {
    const source = join(workspace, 'packages', name);
    const folder = mkdtempSync(join(tmpdir(), 'npm-package-'));
    try {
      copyFileSync(join(source, 'package.json'), join(folder, 'package.json'));
      const project = JSON.parse(
        readFileSync(join(source, 'project.json'), 'utf8'),
      );
      new CopyAssetsHandler({
        rootDir: workspace,
        projectDir: source,
        outputDir: folder,
        assets: project.targets.build.options.assets,
      }).processAllAssetsOnceSync();
      const archive = execFileSync(
        'npm',
        ['pack', '--silent', '--ignore-scripts', '--offline'],
        { cwd: folder, encoding: 'utf8' },
      ).trim();
      const member = (file: string) =>
        execFileSync('tar', ['-xOf', archive, 'package/' + file], {
          cwd: folder,
          encoding: 'utf8',
        });
      expect(JSON.parse(member('package.json')).license).toBe('AGPL-3.0-only');
      expect(member('LICENSE')).toBe(
        readFileSync(join(workspace, 'LICENSE'), 'utf8'),
      );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  },
);
