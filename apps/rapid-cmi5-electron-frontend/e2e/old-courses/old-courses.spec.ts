import { expect, Locator, Page, test } from '@playwright/test';
import JSZip from 'jszip';
import { isUtf8 } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { version } from '../../../../packages/common/package.json';
import {
  courseDirectory,
  launchProject,
  openProject,
  readProjectFile,
} from '../smoke/support/project';

// Each course of test/old-courses was written and exported by an old release.
// It is put into a project in browser storage, exported, opened slide by slide,
// saved and exported again, and every file is compared with the old one.

const root = join(__dirname, '../../../../test/old-courses');
const project = 'local-project';

type Manifest = {
  sets: Record<string, { courses: Record<string, { project: string }> }>;
  files: Record<string, { expected?: string }>;
};
const manifest: Manifest = JSON.parse(
  readFileSync(join(root, 'manifest.json'), 'utf8'),
);

/** The part of a lesson's config.json that these tests read. */
type Lesson = {
  auName: string;
  dirPath: string;
  slides: { filepath: string; content: string }[];
};

// The real player is not built here. The export copies these three files to its
// root and into every lesson, where the old packages list the ones of the player.
const player = {
  'index.html': '<html></html>',
  'cfg.json': '{}',
  'favicon.ico': 'icon',
};

/** A text file is its text, and any other file is tagged as base64. */
type Content = string | { base64: string };
type Files = Record<string, Content>;

type Edit = [from: string | RegExp, to: string];

// The order of the keys of an animation changes.
const animationKeys: Edit = [
  /((?: {4}targetLabel: .+\n)?(?: {4}(?:entrance|exit)Effect: .+\n)+)((?: {4}(?:trigger|duration|delay): .+\n)+)((?: {4}direction: .+\n)?)( {4}enabled: .+\n)/g,
  '$2$4$1$3',
];
const noFinalLineEnd: Edit = [/\n$/, ''];
const oneEmptyLine: Edit = [/\n{3,}/g, '\n\n'];
const noEmptyBlockLine: Edit = [/\}\n\n:::/g, '}\n:::'];

const nodeKey = /(?<=targetNodeKey: ")\d+(?=")/g;
const imageId =
  /(?<= id=")\d{14}-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?=")/g;
const newValue = '<new>';

// Rich text has another spelling for these slides, which a save must not write while
// the author did not change their text. The edits give exactly that spelling, in which
// only the values that the editor makes up may vary. They tell it from a lost text.
const rewritten: Record<string, { edits: Edit[]; varying?: RegExp }> = {
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((number) => [
      `animations/animations/slide-${number}.md`,
      { edits: [animationKeys], varying: nodeKey },
    ]),
  ),
  'blocks/containers/slide-25.md': { edits: [noEmptyBlockLine, oneEmptyLine] },
  'blocks/containers/slide-26.md': { edits: [noEmptyBlockLine] },
  'blocks/text/slide-3.md': {
    edits: [
      ['- dash one\n- dash two', '* dash one\n* dash two'],
      ['__strong__ and _emphasis_', '**strong** and *emphasis*'],
      ['spaces  \n', 'spaces\n'],
      ['Setext heading\n--------------', '## Setext heading'],
      noFinalLineEnd,
    ],
  },
  'blocks/text/slide-12.md': {
    edits: [['[^note]\n\n', `[^note]${'\n'.repeat(8)}`]],
  },
  'blocks/text/slide-16.md': { edits: [oneEmptyLine] },
  'blocks/text/slide-23.md': { edits: [['hidden;  --', 'hidden; --']] },
  'media/media/slide-2.md': { edits: [[/\n:::image/g, '\n\n:::image']] },
  'nested/nested/slide-7.md': {
    edits: [
      [
        '| Key | Value |\n| --- | --- |\n| one<br />two | ![A check pattern](./Assets/Images/pattern.png) |\n',
        '<table class="rc5-table"><thead><tr><th>Key</th><th>Value</th></tr></thead><tbody><tr><td>one<br />two</td><td><img src="./Assets/Images/pattern.png" alt="A check pattern" /></td></tr></tbody></table>',
      ],
    ],
  },
  'nested/nested/slide-9.md': {
    edits: [
      [
        '![A check pattern](./Assets/Images/pattern.png)',
        '<img alt="A check pattern" src="./Assets/Images/pattern.png" />',
      ],
      [/ src=/g, ` id="${newValue}" src=`],
      ['q=1&r=%22', 'q=1\\&r=%22'],
      noFinalLineEnd,
    ],
    varying: imageId,
  },
  'nested/nested/slide-10.md': {
    edits: [
      animationKeys,
      ['::::grid\nStill', ':::grid\nStill'],
      ['column.\n::::\n:::::', 'column.\n:::\n:::::'],
      noFinalLineEnd,
    ],
  },
  'odd-text/odd-text/slide-2.md': {
    edits: [
      ['1 &lt; 2', '1 \\< 2'],
      ['a_b_c', 'a\\_b\\_c'],
      [':smile:', '\\:smile:'],
      ['+ plus one\n+ plus two', '* plus one\n* plus two'],
      [/~~~/g, '```'],
      ['here   \n', 'here\n'],
      oneEmptyLine,
      noFinalLineEnd,
    ],
  },
  'odd-text/odd-text/slide-5.md': {
    edits: [['"questions": []', '"questions": \\[]'], noFinalLineEnd],
  },
  'windows-lines/lines/slide-1.md': { edits: [[/\r\n/g, '\n']] },
};

const unsupported = (type: string, name: string) =>
  `Parsing of the following markdown structure failed: ${JSON.stringify({ type, name })}.`;

// Rich text refuses these slides with this error. Once one of them opens, it has
// to show this content. The tests at the end of this file demand that they open.
const refused: Record<string, { error: string; content: unknown }> = {
  'blocks/text/slide-7.md': {
    error: unsupported('linkReference', 'N/A'),
    content: expect.objectContaining({
      links: [
        ['the guide', 'https://example.com/guide'],
        ['mail', 'mailto:author@example.com'],
        ['Site', 'https://example.com'],
      ],
    }),
  },
  'odd-text/odd-text/slide-6.md': {
    error: unsupported('linkReference', 'N/A'),
    content: expect.objectContaining({
      links: expect.arrayContaining([
        ['full', 'https://example.com/1'],
        ['collapsed', 'https://example.com/2'],
        ['shortcut', 'https://example.com/3'],
      ]),
    }),
  },
  'odd-text/odd-text/slide-4.md': {
    error: unsupported('containerDirective', 'mystery'),
    content: expect.objectContaining({
      lines: expect.arrayContaining([
        'Unknown block',
        'Text before.',
        'Text in a block no release knows.',
        'Text after.',
      ]),
    }),
  },
};

// The manifest marks the slide with this error as an expected import failure.
const importFailure =
  'Error parsing markdown: Unexpected closing tag `</td>`, expected corresponding closing tag for `<br>` (3:104-3:108).';

const readable = (data: Buffer): Content =>
  isUtf8(data) ? data.toString() : { base64: data.toString('base64') };

function textOf(files: Files, path: string) {
  const content = files[path];
  if (typeof content !== 'string') throw new Error(`${path} is not a text.`);
  return content;
}

async function readFolder(folder: string) {
  const files: Record<string, Buffer> = {};
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  for (const entry of entries.filter((item) => item.isFile())) {
    const path = join(entry.parentPath, entry.name);
    files[path.slice(folder.length + 1)] = await readFile(path);
  }
  return files;
}

const allReadable = (files: Record<string, Buffer>): Files =>
  Object.fromEntries(
    Object.entries(files).map(([path, data]) => [path, readable(data)]),
  );

/** Copies the courses into the project folder that the editor has made. */
async function writeProject(page: Page, files: Record<string, Buffer>) {
  await page.evaluate(
    async ({ project, files }) => {
      const storage = await navigator.storage.getDirectory();
      for (const [path, base64] of files) {
        const folders = [project, ...path.split('/')];
        const name = folders.pop();
        if (!name) throw new Error(`No file name in ${path}.`);
        let folder = storage;
        for (const part of folders)
          folder = await folder.getDirectoryHandle(part, { create: true });
        const file = await folder.getFileHandle(name, { create: true });
        const writer = await file.createWritable();
        await writer.write(
          Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)),
        );
        await writer.close();
      }
    },
    {
      project,
      files: Object.entries(files).map(([path, data]) => [
        path,
        data.toString('base64'),
      ]),
    },
  );
}

/** Reads the courses back from the project folder, without the Git data. */
async function readProject(page: Page): Promise<Files> {
  const files = await page.evaluate(async (project) => {
    const found: [string, string][] = [];
    const read = async (folder: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of folder.entries()) {
        if (!prefix && name === '.rapid-git') continue;
        if (handle instanceof FileSystemDirectoryHandle) {
          await read(handle, `${prefix}${name}/`);
        } else if (handle instanceof FileSystemFileHandle) {
          const file = await handle.getFile();
          const bytes = new Uint8Array(await file.arrayBuffer());
          let text = '';
          for (const byte of bytes) text += String.fromCharCode(byte);
          found.push([prefix + name, btoa(text)]);
        }
      }
    };
    const storage = await navigator.storage.getDirectory();
    await read(await storage.getDirectoryHandle(project), '');
    return found;
  }, project);
  return Object.fromEntries(
    files.map(([path, base64]) => [
      path,
      readable(Buffer.from(base64, 'base64')),
    ]),
  );
}

/** Opens the project and picks the course. */
async function openCourse(page: Page, course: string) {
  await openProject(page);
  // The save button replaces its spinner once Git has loaded the project, and
  // the tree lists the lessons of the course that opens on its own.
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('treeitem', { level: 1 }).first()).toBeVisible();
  if ((await courseDirectory(page).inputValue()) !== course) {
    await courseDirectory(page).click();
    await page.getByRole('option', { name: course, exact: true }).click();
  }
  await expect(courseDirectory(page)).toHaveValue(course);
}

const saveButton = (page: Page) =>
  page.getByRole('button', { name: 'Save Files', exact: true });

/** Exports the picked course and returns the files of the package. */
async function exportCourse(page: Page, course: string) {
  // The list shows the picked name before the course is loaded. The export
  // offers the name of the course that is loaded, so it tells when that is done.
  const dialog = page.getByRole('dialog');
  await expect(async () => {
    await page.getByRole('button', { name: 'publish course' }).click();
    const name = await dialog
      .getByRole('textbox', { name: 'Zip Name' })
      .inputValue();
    if (name !== `${course}.zip`) {
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toBeHidden();
    }
    expect(name).toBe(`${course}.zip`);
  }).toPass({ timeout: 30_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  await expect(dialog).toBeHidden();
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  const files: Files = {};
  for (const { dir, name } of Object.values(archive.files))
    if (!dir)
      files[name] = readable(await archive.files[name].async('nodebuffer'));
  return files;
}

/** The package of the old release, with the course files of the project. */
function packageOf(
  packaged: Files,
  project: Files,
  course: string,
  lessons: Lesson[],
): Files {
  const expected = { ...packaged };
  delete expected['files.json'];
  for (const [path, content] of Object.entries(project))
    if (path.startsWith(`${course}/`))
      expected[`compiled_course/blocks/${path}`] = content;
  for (const [name, content] of Object.entries(player)) {
    expected[name] = content;
    for (const { dirPath } of lessons)
      expected[`compiled_course/blocks/${dirPath}/${name}`] = content;
  }
  return expected;
}

const richText = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' }).first();

const parseError = (page: Page) =>
  page.getByText(
    /^(Error parsing markdown|Parsing of the following markdown structure failed): /,
  );

/** Checks that rich text shows the first heading, or else the first line. */
async function expectStart(page: Page, content: string) {
  if (content) await expect(startOf(page, content)).toBeVisible();
  else await expect(richText(page)).toHaveText('');
  await expect(parseError(page)).toBeHidden();
}

function startOf(page: Page, content: string): Locator {
  const title = content.match(/^# (.+?)\r?$/m)?.[1];
  if (title)
    return richText(page).getByRole('heading', {
      level: 1,
      name: title,
      exact: true,
    });
  return richText(page).getByText(content.split('\n')[0], { exact: true });
}

/**
 * Returns the lines and the links that rich text shows, or nothing if it
 * refuses the slide with the known error.
 */
async function readRefused(page: Page, content: string, error: string) {
  await expect(
    startOf(page, content).or(parseError(page)).first(),
  ).toBeVisible();
  if (await parseError(page).isVisible()) {
    await expect(parseError(page)).toHaveText(error);
    return undefined;
  }
  return {
    lines: (await richText(page).innerText()).split('\n').filter(Boolean),
    links: await richText(page)
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => [link.textContent, link.getAttribute('href')]),
      ),
  };
}

/** Opens the lesson in the tree and then the slide with this number. */
async function openSlide(page: Page, lesson: Lesson, number: number) {
  const item = page
    .getByRole('tree', { name: 'directory tree' })
    .getByRole('treeitem', { level: 1, name: new RegExp(`^${lesson.auName}`) });
  if ((await item.getAttribute('aria-expanded')) !== 'true') await item.click();
  await item
    .getByRole('treeitem', { name: new RegExp(`^Slide ${number} `) })
    .click();
  await expect(
    page.getByText(`${number} / ${lesson.slides.length}`, { exact: true }),
  ).toBeVisible();
}

/**
 * Loads the code editor from the installed package, its worker included. The page
 * uses an editor that is there already, so it asks no public server for one.
 */
async function loadCodeEditor(page: Page) {
  await page.route('/vs/**', (route) => {
    const file = new URL(route.request().url()).pathname.slice('/vs/'.length);
    return route.fulfill({
      path: join('node_modules/monaco-editor/min/vs', file),
    });
  });
  await page.addScriptTag({ url: '/vs/loader.js' });
  await page.addScriptTag({
    content: `
    require.config({ paths: { vs: '/vs' } });
    require(['vs/editor/editor.main'], () => {
      document.documentElement.dataset.codeEditor = 'ready';
    });
  `,
  });
  await expect(page.locator('html')).toHaveAttribute(
    'data-code-editor',
    'ready',
  );
}

/** Opens every slide and checks that it shows its text in rich text. */
async function visitSlides(
  page: Page,
  set: string,
  folder: string,
  lesson: Lesson,
) {
  for (const [index, { filepath, content }] of lesson.slides.entries()) {
    const worker = content.includes(':::codeRunner')
      ? page.waitForEvent('requestfinished', (request) =>
          request.url().includes('/vs/base/worker/workerMain.js'),
        )
      : undefined;
    await openSlide(page, lesson, index + 1);
    const { expected } =
      manifest.files[`${set}/projects/${folder}/${filepath}`];
    if (expected) {
      expect(expected).toMatch(/^import failure: /);
      await expect(parseError(page)).toHaveText(importFailure);
    } else if (refused[filepath]) {
      const { error, content: known } = refused[filepath];
      const shown = await readRefused(page, content, error);
      if (shown) expect(shown).toEqual(known);
    } else {
      await expectStart(page, content);
      if (worker) {
        // Leaving the slide during the download of the worker is an error.
        await expect(
          richText(page).locator('.monaco-editor .view-lines').first(),
        ).toBeVisible();
        await worker;
      }
    }
  }
}

/**
 * Types a character on the open slide and removes it, because the course can
 * only be saved after an edit, and saves it without a commit. Returns the
 * metadata of the course as they were stored just before.
 */
async function saveUnchanged(page: Page, metadata: string) {
  await richText(page).getByRole('heading').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.keyboard.press('Backspace');
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  const before = await readProjectFile(page, metadata);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  return before ?? '';
}

/** Returns the time of the last save, and fails if it is not a valid one. */
function buildTimeOf(metadata: string) {
  const time = metadata.match(/^buildTime: (.+)$/m)?.[1] ?? '';
  expect(new Date(time).toISOString()).toBe(time);
  return time;
}

/** Applies the known edits to a slide of the old release. */
const rewrite = (text: string, edits: Edit[]) =>
  edits.reduce((result, [from, to]) => result.replace(from, to), text);

/** The lessons of a course, as the old release exported them. */
const lessonsOf = (packaged: Record<string, Buffer>): Lesson[] =>
  Object.entries(packaged)
    .filter(([path]) => basename(path) === 'config.json')
    .map(([, data]) => JSON.parse(data.toString()));

const pick = (files: Files, paths: string[]): Files =>
  Object.fromEntries(paths.map((path) => [path, files[path]]));

test.beforeEach(async ({ context }) => {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(player)) zip.file(name, content);
  const body = await zip.generateAsync({ type: 'nodebuffer' });
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body, contentType: 'application/zip' }),
  );
});

/** Makes a project from an old one, or from one course of it, and opens it. */
async function openOldCourse(
  page: Page,
  course: string,
  { set, folder, alone }: { set: string; folder: string; alone?: boolean },
) {
  const files = await readFolder(join(root, set, 'projects', folder));
  const written = Object.fromEntries(
    Object.entries(files).filter(
      ([path]) => !alone || path.startsWith(`${course}/`),
    ),
  );
  const packaged = await readFolder(join(root, set, 'packages', course));
  const stored = allReadable(written);
  await launchProject(page);
  await writeProject(page, written);
  expect(await readProject(page)).toEqual(stored);
  await openCourse(page, course);
  return {
    stored,
    packaged: allReadable(packaged),
    lessons: lessonsOf(packaged),
  };
}

for (const [set, { courses }] of Object.entries(manifest.sets)) {
  for (const [course, { project: folder }] of Object.entries(courses)) {
    test(`${set} ${course} opens, saves and exports as the release wrote it`, async ({
      page,
    }) => {
      const { stored, packaged, lessons } = await openOldCourse(page, course, {
        set,
        folder,
      });

      await test.step('the export has the files of the old package', async () => {
        const expected = packageOf(packaged, stored, course, lessons);
        const compiled = (paths: string[]) =>
          paths.filter((path) => path.startsWith('compiled_course/')).sort();
        expect(compiled(Object.keys(expected))).toEqual(
          compiled(Object.keys(JSON.parse(textOf(packaged, 'files.json')))),
        );
        expect(await exportCourse(page, course)).toEqual(expected);
      });

      await test.step('every slide opens in rich text', async () => {
        if (course === 'quizzes') await loadCodeEditor(page);
        for (const lesson of lessons)
          await visitSlides(page, set, folder, lesson);
      });

      const changing = Object.keys(rewritten).filter((path) =>
        path.startsWith(`${course}/`),
      );
      const metadata = `${course}/RC5.yaml`;
      const { before, saved } =
        await test.step('save without a change', async () => {
          // The typing goes to a slide that rich text does not rewrite, if there is one.
          const steady = lessons.flatMap((lesson) =>
            lesson.slides.flatMap(({ filepath, content }, index) =>
              !changing.includes(filepath) && /^# /m.test(content)
                ? [{ lesson, number: index + 1, content }]
                : [],
            ),
          );
          const { lesson, number, content } = steady[0] ?? {
            lesson: lessons[0],
            number: 1,
            content: lessons[0].slides[0].content,
          };
          await openSlide(page, lesson, number);
          await expectStart(page, content);
          const before = await saveUnchanged(page, metadata);
          return { before, saved: await readProject(page) };
        });

      await test.step('the save loses nothing', async () => {
        expect(Object.keys(saved).sort()).toEqual(Object.keys(stored).sort());

        // The editor records when and with which release it saved the course.
        const time = buildTimeOf(textOf(saved, metadata));
        expect(Date.parse(time)).toBeGreaterThan(
          Date.parse(buildTimeOf(before)),
        );
        const expected: Files = {
          ...stored,
          [metadata]: textOf(stored, metadata)
            .replace(/^buildTime: .+$/m, `buildTime: ${time}`)
            .replace(/^rc5Version: .+$/m, `rc5Version: ${version}`),
        };
        const found = { ...saved };
        for (const path of changing) {
          if (saved[path] === stored[path]) continue;
          const { edits, varying } = rewritten[path];
          const plain = (text: string) =>
            varying ? text.replace(varying, newValue) : text;
          found[path] = plain(textOf(saved, path));
          expected[path] = plain(rewrite(textOf(stored, path), edits));
        }
        expect(found).toEqual(expected);
      });

      await test.step('the next export has the saved files', async () => {
        const expected = packageOf(packaged, saved, course, lessons);
        for (const lesson of lessons)
          expected[`compiled_course/blocks/${lesson.dirPath}/config.json`] =
            JSON.stringify(
              {
                ...lesson,
                slides: lesson.slides.map((slide) => ({
                  ...slide,
                  content: textOf(saved, slide.filepath),
                })),
              },
              null,
              2,
            );
        expect(await exportCourse(page, course)).toEqual(expected);
      });

      // The author did not change the text of these slides, so they stay as they were.
      expect(pick(saved, changing)).toEqual(pick(stored, changing));
    });
  }
}

/**
 * Opens a refused slide after the one before it, and returns what rich text
 * shows, which is nothing if it still refuses the slide.
 */
async function openRefused(page: Page, path: string) {
  const [course] = path.split('/');
  const { lessons } = await openOldCourse(page, course, {
    set: 'v0.28.0',
    folder: 'fixtures',
    alone: true,
  });
  for (const lesson of lessons) {
    const index = lesson.slides.findIndex(({ filepath }) => filepath === path);
    if (index < 0) continue;
    await openSlide(page, lesson, index);
    await expectStart(page, lesson.slides[index - 1].content);
    await openSlide(page, lesson, index + 1);
    const { error, content: known } = refused[path];
    const { content } = lesson.slides[index];
    return { known, shown: await readRefused(page, content, error) };
  }
  throw new Error(`No lesson has ${path}.`);
}

test('a slide with a reference link among other links opens in rich text', async ({
  page,
}) => {
  const { known, shown } = await openRefused(page, 'blocks/text/slide-7.md');

  // The author can edit a slide with a reference link only as Markdown.
  test.fail(true, 'A reference link keeps the slide from opening.');
  expect(shown).toEqual(known);
});

test('a slide with every kind of reference link opens in rich text', async ({
  page,
}) => {
  const { known, shown } = await openRefused(
    page,
    'odd-text/odd-text/slide-6.md',
  );

  // The author can edit a slide with reference links only as Markdown.
  test.fail(true, 'Reference links keep the slide from opening.');
  expect(shown).toEqual(known);
});

test('a slide with an unknown block opens in rich text', async ({ page }) => {
  const { known, shown } = await openRefused(
    page,
    'odd-text/odd-text/slide-4.md',
  );

  // The author can edit the text around a block of another tool only as Markdown.
  test.fail(true, 'An unknown block keeps the slide from opening.');
  expect(shown).toEqual(known);
});
