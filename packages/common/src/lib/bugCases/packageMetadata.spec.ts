import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CopyAssetsHandler } from '@nx/js/src/utils/assets/copy-assets-handler';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const workspace = resolve(__dirname, '../../../../..');
const read = (file: string) => readFileSync(join(workspace, file), 'utf8');

type Step = { run?: string; 'working-directory'?: string };
type Job = { strategy?: { matrix?: { include?: { platform: string }[] } } };

it('publishes each package after the packages it depends on', () => {
  const steps: Step[] = parse(read('.github/workflows/release.yml')).jobs
    .publish.steps;
  const published = steps
    .filter((step) => step.run?.startsWith('npm publish'))
    .map((step) =>
      JSON.parse(
        read(
          join(
            String(step['working-directory']).replace('dist/', ''),
            'package.json',
          ),
        ),
      ),
    );
  const names = published.map((manifest) => manifest.name);

  expect(names).toHaveLength(3);
  published.forEach((manifest, position) => {
    const needed = Object.keys(manifest.dependencies ?? {}).filter((name) =>
      names.includes(name),
    );
    expect(names.slice(0, position), manifest.name).toEqual(
      expect.arrayContaining(needed),
    );
  });
});

it('names every released platform in the installation guide', () => {
  const labels: Record<string, string> = {
    darwin: 'macOS',
    win32: 'Windows',
    linux: 'Linux',
  };
  const jobs: Record<string, Job> = parse(
    read('.github/workflows/release.yml'),
  ).jobs;
  const builds = Object.values(jobs).flatMap(
    (job) => job.strategy?.matrix?.include ?? [],
  );
  const released = [...new Set(builds.map(({ platform }) => platform))];
  const readme = read('README.md');
  const guide = readme.split('## Getting Started')[1].split('\n## ')[0];
  const [download, install] = guide.split('2. Install RapidCMI5');
  const badge = readme
    .split('\n')
    .find((line) => line.includes('badge/platform'));

  expect(released).not.toHaveLength(0);
  for (const key of released) {
    const label = labels[key];
    expect(label, key).toBeDefined();
    expect(badge?.toLowerCase()).toContain(label.toLowerCase());
    expect(download).toContain(`- ${label} `);
    expect(install).toContain(`- ${label}: `);
  }
  for (const key of Object.keys(labels).filter((k) => !released.includes(k))) {
    expect(badge?.toLowerCase()).not.toContain(labels[key].toLowerCase());
    expect(download).not.toContain(`- ${labels[key]} `);
  }
});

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
