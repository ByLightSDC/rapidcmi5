import { expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import AdmZip from 'adm-zip';
import { buildCmi5 } from '../build/buildCmi5';
import { zipCmi5 } from '../build/outputs';

it('packs the course manifest, listed slides and their local media', async () => {
  const root = await mkdtemp(join(tmpdir(), 'course-package-'));
  try {
    const player = join(root, 'player');
    const course = join(root, 'checkout');
    const files = {
      'RC5.yaml': `courseTitle: Example
courseId: https://example.com/demo
blocks:
  - blockName: Introduction
    aus:
      - auName: Start
        dirPath: demo/start
        slides:
          - slideTitle: Hello
            filepath: demo/start/hello.md
`,
      'start/hello.md':
        '![Map](./Assets/Images/a%20map.png)\n<a href="guide.pdf">Read</a>',
      'start/Assets/Images/a map.png': 'map bytes',
      'start/guide.pdf': 'guide bytes',
    };
    const extras = [
      '.git/config',
      '.env',
      'notes.txt',
      'draft.md',
      'start/draft.md',
      'start/Assets/Images/other.png',
      'start/notes.txt',
      'other/hello.md',
    ];
    for (const [file, content] of Object.entries({
      ...files,
      ...Object.fromEntries(extras.map((file) => [file, 'extra bytes'])),
    })) {
      const target = join(course, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await mkdir(player);
    for (const file of ['index.html', 'cfg.json', 'favicon.ico']) {
      await writeFile(join(player, file), '{}');
    }
    await buildCmi5(course, player);
    const archive = new AdmZip(zipCmi5(player, join(root, 'demo.zip')));
    const prefix = 'compiled_course/blocks/demo/';
    for (const [file, content] of Object.entries(files)) {
      expect(archive.readAsText(prefix + file)).toBe(content);
    }
    expect(
      archive
        .getEntries()
        .filter(
          (entry) =>
            !entry.isDirectory &&
            archive.readAsText(entry).includes('extra bytes'),
        )
        .map((entry) => entry.entryName),
    ).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
