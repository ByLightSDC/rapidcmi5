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

it('installs menu icons at standard hicolor sizes in the Debian package', () => {
  const maker = JSON.parse(
    read('apps/rapid-cmi5-electron/src/app/options/maker.options.json'),
  );
  const icons = 'apps/rapid-cmi5-electron/icons';
  expect(maker.deb.fpm).toContain(`${icons}/=/usr/share/icons/hicolor/`);
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    const png = readFileSync(
      join(workspace, icons, `${size}x${size}`, 'apps', 'RapidCMI5.png'),
    );
    expect(png.toString('ascii', 1, 4)).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
  }
});

it('offers both Linux downloads for each release architecture', () => {
  const maker = JSON.parse(
    read('apps/rapid-cmi5-electron/src/app/options/maker.options.json'),
  );
  const { jobs } = parse(read('.github/workflows/release.yml'));
  const desktop = jobs['build-electron'];
  const uploads: string = desktop.steps.find(
    (step: Step & { with?: { files?: string } }) => step.with?.files,
  ).with.files;
  const downloads: string = jobs['create-release'].steps.find(
    (step: Step & { with?: { body?: string } }) => step.with?.body,
  ).with.body;
  const platforms: { platform: string; arch: string }[] =
    desktop.strategy.matrix.include;
  const architectures = platforms
    .filter(({ platform }) => platform === 'linux')
    .map(({ arch }) => arch);
  const guide = read('README.md')
    .split('## Getting Started')[1]
    .split('\n## ')[0];

  expect(architectures.sort()).toEqual(['arm64', 'x64']);
  for (const format of ['AppImage', 'deb']) {
    expect(maker.linux.target).toContainEqual({ target: format });
    expect(uploads).toContain(`dist/executables/*.${format}\n`);
  }
  const manifest = JSON.parse(read('apps/rapid-cmi5-electron/package.json'));
  expect(maker.deb.desktop?.entry.StartupWMClass).toBe(manifest.name);
  expect(maker.deb.depends).toContain('libc6 (>= 2.34)');
  expect(maker.deb.packageName).toBe('rapidcmi5');
  expect(maker.deb.artifactName).toBe(
    '${productName}-${version}-${arch}.${ext}',
  );
  for (const arch of architectures) {
    const version = '${{ steps.get_version.outputs.version }}';
    const suffix = arch === 'x64' ? 'amd64' : arch;
    expect(downloads).toContain(`RapidCMI5-${version}-${suffix}.deb`);
    expect(downloads).toContain(
      `RapidCMI5-${version}${arch === 'x64' ? '' : '-' + arch}.AppImage`,
    );
  }
  expect(guide).toContain('sudo apt install ./RapidCMI5-x.y.z-amd64.deb');
  expect(guide).toContain('RapidCMI5-x.y.z-arm64.deb');
  expect(guide).toContain('chmod +x RapidCMI5-x.y.z.AppImage');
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
