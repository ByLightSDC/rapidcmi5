import { expect, Page, test } from '@playwright/test';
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
} from '../smoke/support/project';

// Each course of test/old-courses was written and exported by an old release.
// It is put into a project in browser storage, exported, opened slide by slide
// and saved, and every file is compared with the one of the old release.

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
  slides: { filepath: string; content: string }[];
};

// The real player is not built here. The export copies these three files into
// every lesson, and the stored packages leave the player out as well.
const player = {
  'index.html': '<html></html>',
  'cfg.json': '{}',
  'favicon.ico': 'icon',
};

type Files = Record<string, string>;

// Rich text writes these slides in another spelling when they were only opened
// and left. Every other file has to stay as it is.
const rewritten: Record<string, string[]> = {
  animations: [1, 2, 3, 4, 5, 6].map((n) => `animations/slide-${n}.md`),
  blocks: [
    'containers/slide-25.md',
    'containers/slide-26.md',
    'text/slide-3.md',
    'text/slide-12.md',
    'text/slide-16.md',
    'text/slide-23.md',
  ],
  media: ['media/slide-2.md'],
  nested: ['nested/slide-7.md', 'nested/slide-9.md', 'nested/slide-10.md'],
  'odd-text': ['odd-text/slide-2.md', 'odd-text/slide-5.md'],
  'windows-lines': ['lines/slide-1.md'],
};

// The tests at the end of this file check that these slides open.
const unopened = [
  'blocks/text/slide-7.md',
  'odd-text/odd-text/slide-4.md',
  'odd-text/odd-text/slide-6.md',
];

// The manifest marks the slide with this error as an expected import failure.
const importFailure =
  'Error parsing markdown: Unexpected closing tag `</td>`, expected corresponding closing tag for `<br>` (3:104-3:108).';

/** Shows a text file as its text and any other file as base64. */
const readable = (data: Buffer) =>
  data.toString(isUtf8(data) ? 'utf8' : 'base64');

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
        if (name === '.rapid-git') continue;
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

/** Opens the project and picks the course, and waits until it is loaded. */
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
  // The list shows the picked name before the course is loaded. The export
  // offers the name of the course that is loaded, so it tells when that is done.
  const dialog = page.getByRole('dialog');
  await expect(async () => {
    await page.getByRole('button', { name: 'publish course' }).click();
    const name = await dialog
      .getByRole('textbox', { name: 'Zip Name' })
      .inputValue();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(name).toBe(`${course}.zip`);
  }).toPass({ timeout: 30_000 });
}

const saveButton = (page: Page) =>
  page.getByRole('button', { name: 'Save Files', exact: true });

/** Exports the open course and returns its files without the player. */
async function exportCourse(page: Page) {
  await page.getByRole('button', { name: 'publish course' }).click();
  const dialog = page.getByRole('dialog');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  await expect(dialog).toBeHidden();
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  const files: Files = {};
  for (const { dir, name } of Object.values(archive.files)) {
    if (dir || basename(name) in player) continue;
    files[name] = readable(await archive.files[name].async('nodebuffer'));
  }
  return files;
}

const richText = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' }).first();

const parseError = (page: Page) =>
  page.getByText(
    /^(Error parsing markdown|Parsing of the following markdown structure failed): /,
  );

/** Finds the first heading, or else the first line, of a slide in rich text. */
function startOf(page: Page, content: string) {
  const title = content.match(/^# (.+?)\r?$/m)?.[1];
  if (title)
    return richText(page).getByRole('heading', {
      level: 1,
      name: title,
      exact: true,
    });
  const [line] = content.split('\n');
  return line
    ? richText(page).getByText(line, { exact: true })
    : richText(page);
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

/** Opens every slide and checks that it shows its text in rich text. */
async function visitSlides(
  page: Page,
  set: string,
  folder: string,
  lesson: Lesson,
) {
  for (const [index, { filepath, content }] of lesson.slides.entries()) {
    await openSlide(page, lesson, index + 1);
    const { expected } =
      manifest.files[`${set}/projects/${folder}/${filepath}`];
    if (expected) {
      expect(expected).toMatch(/^import failure: /);
      await expect(parseError(page)).toHaveText(importFailure);
    } else if (unopened.includes(filepath)) {
      await expect(
        startOf(page, content).or(parseError(page)).first(),
      ).toBeVisible();
    } else {
      await expect(startOf(page, content)).toBeVisible();
      await expect(parseError(page)).toBeHidden();
    }
  }
}

/**
 * Types a character on the open slide and removes it, because the course can
 * only be saved after an edit, and saves it without a commit.
 */
async function saveUnchanged(page: Page) {
  await richText(page).getByRole('heading').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.keyboard.press('Backspace');
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

/** The lessons of a course, as the old release exported them. */
const lessonsOf = (packaged: Record<string, Buffer>): Lesson[] =>
  Object.entries(packaged)
    .filter(([path]) => basename(path) === 'config.json')
    .map(([, data]) => JSON.parse(data.toString()));

const pick = (files: Files, paths: string[]): Files =>
  Object.fromEntries(paths.map((path) => [path, files[path]]));

const omit = (files: Files, paths: string[]): Files =>
  Object.fromEntries(
    Object.entries(files).filter(([path]) => !paths.includes(path)),
  );

test.beforeEach(async ({ context }) => {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(player)) zip.file(name, content);
  const body = await zip.generateAsync({ type: 'nodebuffer' });
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body, contentType: 'application/zip' }),
  );
});

/** Makes a project from an old one and opens one of its courses. */
async function openOldCourse(
  page: Page,
  set: string,
  folder: string,
  course: string,
) {
  const written = await readFolder(join(root, set, 'projects', folder));
  const packaged = await readFolder(join(root, set, 'packages', course));
  const stored = allReadable(written);
  await launchProject(page);
  await writeProject(page, written);
  expect(await readProject(page)).toEqual(stored);
  await openCourse(page, course);
  return { stored, packaged, lessons: lessonsOf(packaged) };
}

for (const [set, { courses }] of Object.entries(manifest.sets)) {
  for (const [course, { project: folder }] of Object.entries(courses)) {
    test(`${set} ${course} opens, saves and exports as the release wrote it`, async ({
      page,
    }) => {
      const { stored, packaged, lessons } = await openOldCourse(
        page,
        set,
        folder,
        course,
      );

      await test.step('the export has the files of the old package', async () => {
        const { 'files.json': list, ...expected } = allReadable(packaged);
        for (const [path, text] of Object.entries(stored)) {
          if (path.startsWith(`${course}/`))
            expected[`compiled_course/blocks/${path}`] = text;
        }
        const listed = Object.keys(JSON.parse(list)).filter(
          (path) =>
            path.startsWith('compiled_course/') && !(basename(path) in player),
        );
        expect(
          Object.keys(expected)
            .filter((path) => path.startsWith('compiled_course/'))
            .sort(),
        ).toEqual(listed.sort());
        expect(await exportCourse(page)).toEqual(expected);
      });

      await test.step('every slide opens in rich text', async () => {
        for (const lesson of lessons)
          await visitSlides(page, set, folder, lesson);
      });

      const changing = (rewritten[course] ?? []).map(
        (path) => `${course}/${path}`,
      );
      const metadata = `${course}/RC5.yaml`;
      const saved = await test.step('save without a change', async () => {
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
        await expect(startOf(page, content)).toBeVisible();
        await saveUnchanged(page);
        return readProject(page);
      });

      await test.step('every steady file is kept', async () => {
        const time = /^buildTime: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/m;
        // The editor records when and with which release it saved the course.
        expect(saved[metadata]).toMatch(time);
        expect(saved[metadata].replace(time, 'buildTime: <time>')).toBe(
          stored[metadata]
            .replace(time, 'buildTime: <time>')
            .replace(/^rc5Version: .+$/m, `rc5Version: ${version}`),
        );
        expect(omit(saved, [metadata, ...changing])).toEqual(
          omit(stored, [metadata, ...changing]),
        );
      });

      if (!changing.length) return;
      // Slides that the author only opened are stored in another spelling with the next save.
      test.fail(true, 'A save rewrites slides that were only opened.');
      expect(pick(saved, changing)).toEqual(pick(stored, changing));
    });
  }
}

/**
 * Opens a slide of an old course after the one before it, and returns the
 * lines and the links that rich text shows, which are none if it does not open.
 */
async function readInRichText(page: Page, course: string, number: number) {
  const { lessons } = await openOldCourse(page, 'v0.28.0', 'fixtures', course);
  const [lesson] = lessons;
  const { content: before } = lesson.slides[number - 2];
  await openSlide(page, lesson, number - 1);
  await expect(startOf(page, before)).toBeVisible();

  await openSlide(page, lesson, number);
  const start = startOf(page, lesson.slides[number - 1].content);
  await expect(start.or(parseError(page)).first()).toBeVisible();
  if (!(await start.isVisible())) return { lines: [], links: [] };
  return {
    lines: (await richText(page).innerText()).split('\n').filter(Boolean),
    links: await richText(page)
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => [link.textContent, link.getAttribute('href')]),
      ),
  };
}

test('a slide with a reference link among other links opens in rich text', async ({
  page,
}) => {
  const { links } = await readInRichText(page, 'blocks', 7);

  // The author can edit a slide with a reference link only as Markdown.
  test.fail(true, 'A reference link keeps the slide from opening.');
  expect(links).toEqual([
    ['the guide', 'https://example.com/guide'],
    ['mail', 'mailto:author@example.com'],
    ['Site', 'https://example.com'],
  ]);
});

test('a slide with every kind of reference link opens in rich text', async ({
  page,
}) => {
  const { links } = await readInRichText(page, 'odd-text', 6);

  // The author can edit a slide with reference links only as Markdown.
  test.fail(true, 'Reference links keep the slide from opening.');
  expect(links).toEqual(
    expect.arrayContaining([
      ['full', 'https://example.com/1'],
      ['collapsed', 'https://example.com/2'],
      ['shortcut', 'https://example.com/3'],
    ]),
  );
});

test('a slide with an unknown block opens in rich text', async ({ page }) => {
  const { lines } = await readInRichText(page, 'odd-text', 4);

  // The author can edit the text around a block of another tool only as Markdown.
  test.fail(true, 'An unknown block keeps the slide from opening.');
  expect(lines).toEqual(
    expect.arrayContaining([
      'Unknown block',
      'Text before.',
      'Text in a block no release knows.',
      'Text after.',
    ]),
  );
});
