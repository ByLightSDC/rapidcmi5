import { expect, Page, test } from './support/test';
import { workspaceRoot } from '@nx/devkit';
import JSZip from 'jszip';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

// These tests export a lesson with a code runner through the command line and
// open it with the built player. An LMS serves a package below a path of its
// own, so the lesson is opened below one too. In test mode the player starts
// only below /course/blocks/name/au, so the package lies in a folder under it.
const packagePath = '/course/blocks/name/au/pluginfile.php/7/content/1/';
const lessonPath = 'compiled_course/blocks/maps/intro/index.html';

const course = `courseTitle: Maps
courseId: https://example.com/maps
blocks:
  - blockName: maps
    aus:
      - auName: Intro
        dirPath: maps/intro
        slides:
          - slideTitle: Slide 1
            filepath: maps/intro/slide-1.md
            content: ""
          - slideTitle: Slide 2
            filepath: maps/intro/slide-2.md
            content: ""
`;

function codeRunnerSlide(programmingLanguage: string, code: string) {
  const activity = JSON.stringify({
    title: `Code in ${programmingLanguage}`,
    cmi5QuizId: `code-in-${programmingLanguage}`,
    programmingLanguage,
    student: code,
    evaluator: code,
  });
  return `:::codeRunner\n\`\`\`json\n${activity}\n\`\`\`\n:::\n`;
}

const contentTypes: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};

// One worker takes all the tests, so the player and the lesson are built once.
test.describe.configure({ mode: 'default' });

let exported: JSZip;
let server: Server | undefined;

async function exportCourse() {
  const run = (...command: string[]) =>
    execFileSync(process.execPath, command, {
      cwd: workspaceRoot,
      stdio: 'inherit',
    });
  run(
    require.resolve('nx/bin/nx.js'),
    'run-many',
    '--target=build',
    '--projects=cc-cmi5-player,cmi5-builder',
  );
  const folder = await mkdtemp(join(tmpdir(), 'exported-text-editor-'));
  try {
    const source = join(folder, 'maps');
    await mkdir(join(source, 'intro'), { recursive: true });
    await writeFile(join(source, 'RC5.yaml'), course);
    await writeFile(
      join(source, 'intro', 'slide-1.md'),
      codeRunnerSlide('python3', 'print(42)'),
    );
    await writeFile(
      join(source, 'intro', 'slide-2.md'),
      codeRunnerSlide('java', 'public class Maps {}'),
    );
    // The build writes the course into the player folder that it is given.
    const player = join(folder, 'player');
    await cp(join(workspaceRoot, 'dist/apps/cc-cmi5-player'), player, {
      recursive: true,
    });
    const zip = join(folder, 'maps.zip');
    const builder = join(workspaceRoot, 'dist/apps/cmi5-builder/main.js');
    run(builder, 'build', source, player, '--zip', zip);
    return await JSZip.loadAsync(await readFile(zip));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Serves the package below packagePath, and lets a test answer a file itself. */
async function openLesson(
  page: Page,
  answer: (
    name: string,
    response: ServerResponse,
  ) => boolean | Promise<boolean>,
) {
  server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const name = decodeURIComponent(pathname.slice(packagePath.length));
    if (await answer(name, response)) return;
    const file = pathname.startsWith(packagePath) && exported.file(name);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    const type = contentTypes[extname(name)] ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': type });
    response.end(await file.async('nodebuffer'));
  });
  await new Promise<void>((resolve) =>
    server?.listen(0, '127.0.0.1', () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  const launch = new URLSearchParams({
    endpoint: 'test',
    fetch: 'test',
    actor: 'test',
    activityId: 'test',
    registration: 'test',
  });
  await page.goto(
    `http://127.0.0.1:${port}${packagePath}${lessonPath}?${launch}`,
  );
}

/** Answers requests for the public editor with the installed one. */
async function servePublicEditor(page: Page) {
  const files = join(workspaceRoot, 'node_modules/monaco-editor/min/vs');
  await page
    .context()
    .route('https://cdn.jsdelivr.net/npm/monaco-editor@*/**', async (route) => {
      const name = new URL(route.request().url()).pathname.split('/min/vs/')[1];
      if (extname(name) !== '.js')
        return route.fulfill({ path: join(files, name) });
      // The public files can load after the files of the package. The block
      // keeps the names of the installed files apart when they load twice. The
      // loader stays as it is, because the public one throws then as well.
      const source = await readFile(join(files, name), 'utf8');
      let body = name === 'loader.js' ? source + '\n' : `{${source}\n}`;
      // The installed editor replaces define, so a second copy needs the first one.
      if (name === 'editor/editor.main.js')
        body = `window.define = window.require.define;${body}`;
      // The public editor passes its API inside an object.
      if (name === 'loader.js')
        body += `{
          const load = window.require;
          window.require = Object.assign(
            (names, loaded, failed) => load(names, (m) => loaded({ m }), failed),
            load,
          );
        }`;
      return route.fulfill({ contentType: 'text/javascript', body });
    });
}

async function editCode(page: Page) {
  const line = page.locator('.monaco-editor .view-line').first();
  await expect(line).toHaveText('print(42)', { timeout: 40_000 });
  await line.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('return 42');
  await expect(line).toHaveText('return 42');
}

/** Opens the second code runner, whose language the editor has not loaded yet. */
async function openJavaSlide(page: Page) {
  await page.getByRole('button', { name: 'Next Slide' }).first().click();
  const line = page.locator('.monaco-editor .view-line').first();
  await expect(line).toHaveText('public class Maps {}', { timeout: 40_000 });
  // Code without its language is one piece in one color.
  await expect(line.locator('span[class*="mtk"]')).not.toHaveCount(1);
}

// The text editor rejects its open work with this name when it closes.
test.use({ expectedPageErrors: ['Canceled'] });

let pageErrors: string[];

test.beforeAll(async () => {
  // The production build of the player takes minutes on a CI runner.
  test.setTimeout(600_000);
  exported = await exportCourse();
});

test.beforeEach(async ({ context, page }) => {
  pageErrors = [];
  page.on('pageerror', ({ message }) => {
    // The editor reports this when a slide closes while it is still working.
    if (message !== 'Canceled') pageErrors.push(message);
  });
  await context.route(
    ({ hostname }) => hostname !== '127.0.0.1',
    (route) => route.abort(),
  );
});

test.afterEach(async ({ page }) => {
  // A page that is still loading a file must not lose its server.
  await page.close();
  server?.close();
  server?.closeAllConnections();
});

test('an exported code runner brings the licences of its editor', async () => {
  for (const [file, text] of [
    ['LICENSE', 'Microsoft Corporation'],
    ['ThirdPartyNotices.txt', 'THIRD-PARTY SOFTWARE NOTICES'],
  ])
    expect(await exported.file(`assets/vs/${file}`)?.async('string')).toContain(
      text,
    );
});

test('an exported code runner waits for its own editor on a slow connection', async ({
  page,
}) => {
  await openLesson(page, async (name) => {
    if (name === 'assets/vs/editor/editor.main.js') await setTimeout(20_000);
    return false;
  });
  await expect(page.getByText('Loading text editor…')).toBeVisible();
  await editCode(page);
  await openJavaSlide(page);
  expect(pageErrors).toEqual([]);
});

test('an exported code runner without the editor files uses the public editor', async ({
  page,
}) => {
  await servePublicEditor(page);
  await openLesson(page, (name, response) => {
    if (!name.startsWith('assets/vs/')) return false;
    response.writeHead(404).end();
    return true;
  });
  await editCode(page);
  await openJavaSlide(page);
  expect(pageErrors).toEqual([]);
});

test('an exported code runner uses the public editor when its own styles fail to load', async ({
  page,
}) => {
  await servePublicEditor(page);
  await openLesson(page, (name, response) => {
    if (name !== 'assets/vs/editor/editor.main.css') return false;
    response.writeHead(404).end();
    return true;
  });
  await editCode(page);
  await openJavaSlide(page);
  expect(pageErrors).toEqual([]);
});

test('an exported code runner shows plain text when no editor loads', async ({
  page,
}) => {
  await openLesson(page, (name, response) => {
    if (!name.startsWith('assets/vs/')) return false;
    response.writeHead(404).end();
    return true;
  });
  await expect(
    page.getByRole('alert').filter({ hasText: 'Showing plain text.' }),
  ).toBeVisible();
  const code = page.getByRole('textbox', {
    name: /^Code in python3 editor/,
  });
  await expect(code).toHaveValue('print(42)');
  // Tab leaves plain text, so no other way out is offered.
  await expect(code).not.toHaveAccessibleName(/Ctrl\+M/);
  await expect(page.getByText(/^To leave the editor/)).toHaveCount(0);
  await code.fill('return 42');
  await expect(code).toHaveValue('return 42');
  expect(pageErrors).toEqual([]);
});
