import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, Server } from 'node:http';
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
// The tokens file imports nothing, so the expected values come from the one
// theme source without loading React or MUI into the test runner.
import {
  ProductMode,
  productTokens,
} from '../../../packages/ui/src/lib/styles/theme/tokens';
// The adapters load only the colour helpers of MUI, so they also load without React.
import { cssVariables } from '../../../packages/ui/src/lib/styles/theme/adapters';

const storybookDir = path.resolve(
  workspaceRoot,
  process.env.STORYBOOK_DIR ?? 'dist/storybook/rapid-cmi5-electron-frontend',
);

type IndexEntry = { id: string; title: string; name: string; type: string };

function readEntries(): IndexEntry[] {
  let text: string;
  try {
    text = readFileSync(path.join(storybookDir, 'index.json'), 'utf8');
  } catch {
    throw new Error(
      `No built Storybook in ${storybookDir}. Run "npx nx build-storybook rapid-cmi5-electron-frontend" first.`,
    );
  }
  const index: unknown = JSON.parse(text);
  const listed =
    typeof index === 'object' &&
    index !== null &&
    'entries' in index &&
    typeof index.entries === 'object' &&
    index.entries !== null
      ? Object.values(index.entries)
      : [];
  // The workspace installs no docs addon, so a docs page in the index could
  // only open an error screen. Installing the addon means checking those pages here too.
  const docs = listed.filter(
    (entry) =>
      typeof entry === 'object' && entry !== null && entry.type === 'docs',
  );
  if (docs.length > 0) {
    throw new Error(
      `The Storybook index in ${storybookDir} lists docs pages, which nothing can render.`,
    );
  }
  const entries = listed.filter(
    (entry): entry is IndexEntry =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof entry.id === 'string' &&
      typeof entry.title === 'string' &&
      typeof entry.name === 'string' &&
      entry.type === 'story',
  );
  if (entries.length === 0) {
    throw new Error(`The Storybook index in ${storybookDir} lists no stories.`);
  }
  return entries;
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

/** Serves the built Storybook on a free local port, and nothing outside its folder. */
function serveDirectory(root: string): Promise<Server> {
  const server = createServer((request, response) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(
        new URL(request.url ?? '/', 'http://localhost').pathname,
      );
    } catch {
      response.writeHead(400).end();
      return;
    }
    const file = path.resolve(
      root,
      `.${pathname.endsWith('/') ? `${pathname}index.html` : pathname}`,
    );
    if (!file.startsWith(root + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    readFile(file).then(
      (body) => {
        response.writeHead(200, {
          'content-type':
            contentTypes[path.extname(file)] ?? 'application/octet-stream',
        });
        response.end(body);
      },
      () => response.writeHead(404).end(),
    );
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function rgb(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

// Each explicit mode runs on a device that asks for the other one, so the
// check also shows that the toolbar choice wins over the device.
const cases: {
  preference: 'light' | 'dark' | 'system';
  device: ProductMode;
  mode: ProductMode;
}[] = [
  { preference: 'light', device: 'dark', mode: 'light' },
  { preference: 'dark', device: 'light', mode: 'dark' },
  { preference: 'system', device: 'dark', mode: 'dark' },
  { preference: 'system', device: 'light', mode: 'light' },
];

const scopeSelector = '[style*="--rc-action"]';
const primaryButtonSelector =
  '.MuiButton-contained.MuiButton-colorPrimary:not(.Mui-disabled)';

let server: Server | undefined;
let baseURL = '';

test.beforeAll(async () => {
  server = await serveDirectory(storybookDir);
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The Storybook server has no TCP port.');
  }
  baseURL = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  const running = server;
  if (!running) return;
  await new Promise<void>((resolve, reject) =>
    running.close((error) => (error ? reject(error) : resolve())),
  );
});

async function openEntry(
  page: Page,
  entry: IndexEntry,
  preference: string,
  errors: string[],
) {
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(
    `${baseURL}/iframe.html?id=${encodeURIComponent(entry.id)}&viewMode=story&globals=productMode:${preference}`,
  );
  // Storybook marks the body once the story has rendered or failed to.
  await page.waitForSelector(
    'body.sb-show-main, body.sb-show-errordisplay, body.sb-show-nopreview',
    { state: 'attached' },
  );
  expect(errors).toEqual([]);
  await expect(page.locator('body')).not.toHaveClass(
    /sb-show-errordisplay|sb-show-nopreview/,
  );
  await expect(page.locator(scopeSelector).first()).toBeAttached();
}

/** Checks the amber missing-information example and the red failed action. */
async function expectWarningAndError(page: Page, mode: ProductMode) {
  const warning = rgb(productTokens.surface[mode].warning);
  const critical = rgb(productTokens.surface[mode].critical);
  const courseName = page.locator('.MuiFormControl-root', {
    has: page.getByText('Enter a course name.'),
  });
  await expect(courseName.locator('label')).toHaveCSS('color', warning);
  await expect(courseName.locator('.MuiFormHelperText-root')).toHaveCSS(
    'color',
    warning,
  );
  await expect(
    courseName.locator('.MuiOutlinedInput-notchedOutline'),
  ).toHaveCSS('border-top-color', warning);

  await expect(
    page.locator('.MuiAlert-root', {
      hasText: 'The course could not be exported.',
    }),
  ).toHaveClass(/MuiAlert-standardError/);

  // Nothing outside the failed export is painted in the critical colour. The
  // dark error alert itself still takes its colours from the legacy theme.
  const criticalOutsideFailure = await page
    .locator(`${scopeSelector} *`)
    .evaluateAll(
      (elements, colour) =>
        elements
          .filter((element) => !element.closest('.MuiAlert-standardError'))
          .filter((element) => {
            const style = getComputedStyle(element);
            return [
              style.color,
              style.borderTopColor,
              style.backgroundColor,
              style.fill,
            ].includes(colour);
          })
          .map((element) => element.outerHTML.slice(0, 120)),
      critical,
    );
  expect(criticalOutsideFailure).toEqual([]);
}

/** Checks that every colour role is listed with a swatch painted in its value. */
async function expectSwatches(page: Page, mode: ProductMode) {
  const expected = Object.entries(cssVariables(productTokens, mode))
    .filter(([, value]) => value.startsWith('#'))
    .map(([name, value]) => ({
      label: `${name} ${value}`,
      swatch: rgb(value),
    }));
  const rows = page.locator(`${scopeSelector} li`);
  await expect(rows).toHaveCount(expected.length);
  await expect(rows.first()).toBeVisible();
  const shown = await rows.evaluateAll((items) =>
    items.map((item) => {
      const swatch = item.firstElementChild;
      return {
        label: item.textContent?.trim() ?? '',
        swatch: swatch ? getComputedStyle(swatch).backgroundColor : '',
      };
    }),
  );
  expect(shown).toEqual(expected);
  // The action role is stated here as well, so a wrong mapping in the adapter still fails.
  expect(shown).toContainEqual({
    label: `--rc-action ${productTokens.accent[mode].fill}`,
    swatch: rgb(productTokens.accent[mode].fill),
  });
}

/** Checks that a form taller than the window scrolls to its end between the title and the actions. */
async function expectLongFormScrolls(page: Page) {
  const dialog = page.getByRole('dialog');
  const field = (name: string) =>
    dialog.getByRole('textbox', { name, exact: true });
  const lastField = field('Setting 30');
  const actions = ['Cancel', 'Save'].map((name) =>
    dialog.getByRole('button', { name }),
  );
  await expect(lastField).not.toBeInViewport();

  // The wheel moves only what an author can scroll, while a scroll from a
  // script would also move a form that is cut off.
  await field('Setting 1').hover();
  await page.mouse.wheel(0, 10_000);
  await expect(lastField).toBeInViewport({ ratio: 1 });
  for (const action of actions) {
    await expect(action).toBeInViewport({ ratio: 1 });
  }
}

test('the Mode toolbar switches a story between Dark and Light', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${baseURL}/?path=/story/theme-product-theme--components`);
  const preview = page.frameLocator('#storybook-preview-iframe');
  await expect(preview.locator(scopeSelector).first()).toBeAttached();

  const modes: [string, ProductMode][] = [
    ['Dark', 'dark'],
    ['Light', 'light'],
  ];
  for (const [choice, mode] of modes) {
    const fill = productTokens.accent[mode].fill;
    await page.getByTitle('Colour mode of the product theme').click();
    await page.getByRole('button', { name: choice, exact: true }).click();
    await expect
      .poll(() =>
        preview
          .locator(scopeSelector)
          .first()
          .evaluate((scope) =>
            getComputedStyle(scope).getPropertyValue('--rc-action').trim(),
          ),
      )
      .toBe(fill);
    await expect(preview.locator(primaryButtonSelector).first()).toHaveCSS(
      'background-color',
      rgb(fill),
    );
  }
  expect(errors).toEqual([]);
});

for (const entry of readEntries()) {
  for (const { preference, device, mode } of cases) {
    test(`${entry.title} › ${entry.name} › ${preference} on a ${device} device`, async ({
      page,
    }, testInfo) => {
      const accent = productTokens.accent[mode];
      const surface = productTokens.surface[mode];
      const errors: string[] = [];
      await page.emulateMedia({ colorScheme: device });
      await openEntry(page, entry, preference, errors);

      await expect(page.locator('body')).toHaveCSS(
        'background-color',
        rgb(surface.canvas),
      );

      const actions = await page
        .locator(scopeSelector)
        .evaluateAll((scopes) =>
          scopes.map((scope) =>
            getComputedStyle(scope).getPropertyValue('--rc-action').trim(),
          ),
        );
      expect(actions.length).toBeGreaterThan(0);
      expect(actions.map((value) => value.toUpperCase())).toEqual(
        actions.map(() => accent.fill.toUpperCase()),
      );

      const buttons = await page
        .locator(primaryButtonSelector)
        .evaluateAll((elements) =>
          elements.map((element) => {
            const style = getComputedStyle(element);
            return { background: style.backgroundColor, text: style.color };
          }),
        );
      for (const button of buttons) {
        expect(button).toEqual({
          background: rgb(accent.fill),
          text: rgb(accent.onFill),
        });
      }
      testInfo.annotations.push({
        type: 'primary buttons',
        description: String(buttons.length),
      });

      if (entry.id === 'theme-product-theme--tokens') {
        await expectSwatches(page, mode);
      }
      if (entry.id === 'theme-product-theme--components') {
        expect(buttons.length).toBeGreaterThan(0);
        await expectWarningAndError(page, mode);
      }
      if (entry.id === 'theme-shared-controls--long-dialog') {
        await expectLongFormScrolls(page);
      }

      await page.screenshot({
        path: testInfo.outputPath(`${entry.id}--${preference}-${device}.png`),
        fullPage: true,
      });
      expect(errors).toEqual([]);
    });
  }
}
