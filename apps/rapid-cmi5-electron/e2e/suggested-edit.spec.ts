import { firstEditor } from './first-editor';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  courseButton,
  enableDeveloperTools,
  openFileFolders,
  makeProject,
  recentProject,
  test,
  type Profile,
} from './app-profile';

// The author reviews an edit of the assistant in the real app. Only the
// assistant is a stand-in: a program with the name of Codex, which calls the
// tools of the app over the network as Codex does.

const { resolve } = createRequire(__filename);
const sdk = (file: string) =>
  JSON.stringify(resolve(`@modelcontextprotocol/sdk/client/${file}`));

/** Calls the tool of each file `ask-1.json` and on, and writes its answer beside it. */
const standIn = (folder: string) => `#!${process.execPath}
const fs = require('fs');
const { Client } = require(${sdk('index.js')});
const { StreamableHTTPClientTransport } = require(${sdk('streamableHttp.js')});
const options = process.argv.join('\\n');
const [, url] = /mcp_servers\\.rapidcmi5\\.url=(.*)/.exec(options);
const [, name] = /bearer_token_env_var=(.*)/.exec(options);
const headers = { Authorization: 'Bearer ' + process.env[name] };
(async () => {
  const client = new Client({ name: 'stand-in', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
  for (let number = 1; ; number++) {
    const file = (kind) => ${JSON.stringify(folder)} + '/' + kind + '-' + number + '.json';
    while (!fs.existsSync(file('ask'))) await new Promise((done) => setTimeout(done, 50));
    const answer = await client.callTool(JSON.parse(fs.readFileSync(file('ask'), 'utf8')));
    fs.writeFileSync(file('part'), JSON.stringify(answer));
    fs.renameSync(file('part'), file('answer'));
  }
})();
`;

interface Answer {
  isError?: boolean;
  content: { text: string }[];
  structuredContent?: {
    markdown: string;
    revision: string;
    status: string;
    problem?: string;
  };
}

/**
 * Starts the app with an open course and with the assistant in AI Tools.
 * @param text What the file of the slide holds from an earlier session.
 */
async function start({ folder, projects, launch }: Profile, text?: string) {
  const programs = path.join(folder, 'programs');
  fs.mkdirSync(programs);
  fs.writeFileSync(path.join(programs, 'codex'), standIn(folder), {
    mode: 0o755,
  });
  fs.writeFileSync(path.join(folder, '.profile'), `PATH="${programs}:$PATH"\n`);
  const app = await launch({ HOME: folder, SHELL: '/bin/bash' });
  const window = await firstEditor(app);
  // A case can end with unsaved text. The app then asks before it closes, and
  // Electron answers. Playwright would otherwise answer the same question again.
  app.context().on('dialog', (dialog) => {
    expect(dialog.type()).toBe('beforeunload');
  });
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });

  await makeProject(window, 'first');
  await courseButton(window).click();
  await window
    .getByRole('menuitem', { name: 'New course', exact: true })
    .click();
  await window.getByTestId('field-courseName').fill('Coast');
  await window
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(window.getByRole('dialog')).toBeHidden();
  await expect(slideOf(window)).toBeVisible();
  const slideFile = path.join(projects, 'first/coast/introduction/slide-1.md');
  if (text !== undefined) {
    fs.writeFileSync(slideFile, text);
    for (const name of ['notes.txt', 'plan.txt']) {
      fs.writeFileSync(path.join(projects, 'first', name), 'Tides');
    }
    await window.reload();
    await recentProject(window, 'first').click();
    await expect(slideOf(window).or(window.getByText(refused))).toBeVisible();
  }
  await enableDeveloperTools(window);
  await buttonOf(window, 'AI Tools').click();

  let number = 0;
  const call = async (name: string, args: object = {}): Promise<Answer> => {
    number += 1;
    const file = (kind: string) => path.join(folder, `${kind}-${number}.json`);
    fs.writeFileSync(file('part'), JSON.stringify({ name, arguments: args }));
    fs.renameSync(file('part'), file('ask'));
    await expect
      .poll(() => fs.existsSync(file('answer')), { timeout: 30_000 })
      .toBe(true);
    return JSON.parse(fs.readFileSync(file('answer'), 'utf8'));
  };
  const read = async () => {
    const { structuredContent } = await call('rc5_read_current_slide');
    if (!structuredContent) throw new Error('The slide was not read.');
    return structuredContent;
  };
  const suggest = (markdown: string, expectedRevision: string) =>
    call('rc5_update_current_slide', { markdown, expectedRevision });
  return { app, window, read, suggest, slideFile };
}

/** What the page shows instead of an editor that has crashed. */
const failed = 'Editor failed to load';
const slideOf = (window: Page) =>
  window.getByRole('textbox', { name: 'editable markdown' }).first();
/** What the page shows above a text that rich text would not keep. */
const refused = 'cannot be edited in rich text';
const sourceOf = (window: Page) => window.locator('.cm-content').first();
const cardOf = (window: Page) =>
  window.getByRole('region', { name: 'Suggested edit' });

/** The slide with the marks of an edit, which lies over the editor. */
const shownEdit = (window: Page) =>
  window.getByRole('region', { name: 'Suggested slide' });

const buttonOf = (window: Page, name: string) =>
  window.getByRole('button', { name, exact: true });
async function chooseMoreTool(window: Page, name: string) {
  await buttonOf(window, 'More formatting and Markdown').click();
  await buttonOf(window, name).click();
}

const openSlide = (window: Page, name: string) =>
  window.getByTestId('course-tree').getByText(name, { exact: true }).click();

/** Opens rich text while the page cannot make a button, so that the editor fails to load. */
async function failRichText(window: Page) {
  await window.evaluate(() => {
    const create = document.createElement;
    Object.defineProperty(document, 'createElement', {
      configurable: true,
      value(tag: string, options?: ElementCreationOptions) {
        if (tag === 'button') throw new Error('The button cannot be made.');
        return Reflect.apply(create, document, [tag, options]);
      },
    });
  });
  try {
    await buttonOf(window, 'Back to editor').click();
    await expect(window.getByText(failed)).toBeVisible();
  } finally {
    await window.evaluate(() =>
      Reflect.deleteProperty(document, 'createElement'),
    );
  }
}

/** Replaces the text of the slide in Project Files, and saves it there. */
async function writeFile(
  window: Page,
  slideFile: string,
  shown: string,
  text: string,
) {
  await buttonOf(window, 'Project Files').click();
  const tree = await openFileFolders(window, 'coast', 'introduction');
  await tree.getByText('slide-1.md', { exact: true }).click();
  const lines = window.locator('.monaco-editor .view-lines');
  await expect(lines).toContainText(shown);
  await lines.locator('.view-line').first().click();
  await window.keyboard.press('ControlOrMeta+a');
  await window.keyboard.type(text);
  await buttonOf(window, 'Save').click();
  await expect.poll(() => fs.readFileSync(slideFile, 'utf8')).toBe(text);
}

async function save(window: Page) {
  await buttonOf(window, 'Save Files').click();
  const dialog = window.getByRole('dialog');
  await expect(
    window.getByRole('button', { name: 'Saving', exact: true }),
  ).toBeHidden();
  await expect(dialog).toBeHidden();
}

test.skip(process.platform === 'win32', 'The stand-in is a shell script.');

test('the author applies an edit of the assistant, saves it and can take it back', async ({
  profile,
}) => {
  const { window, read, suggest, slideFile } = await start(profile);
  const card = cardOf(window);
  const slide = slideOf(window);
  const saveButton = window.getByRole('button', {
    name: 'Save Files',
    exact: true,
  });
  const stored = fs.readFileSync(slideFile, 'utf8');

  await test.step('an edit that waits changes nothing', async () => {
    const { markdown, revision } = await read();
    expect(markdown).toBe(stored);
    const answer = await suggest('Harbor and bay', revision);
    expect(answer.structuredContent).toEqual({
      ok: true,
      status: 'waiting',
      slide: 'Slide 1',
    });
    await expect(card).toContainText('Your slide has not changed.');
    await expect(slide).not.toContainText('Harbor and bay');
    await expect(saveButton).toBeDisabled();
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
  });

  await test.step('Apply makes it an unsaved edit of the author', async () => {
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect(slide).toHaveText('Harbor and bay');
    await expect(card).toContainText('Not saved yet.');
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe('Harbor and bay');
    await expect(card).not.toContainText('Not saved yet.');
  });

  await test.step('Take back gives the earlier text', async () => {
    await card.getByRole('button', { name: 'Take back' }).click();
    await expect(card).toBeHidden();
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
  });

  await test.step('typing after the read refuses the edit', async () => {
    const { revision } = await read();
    await slide.click();
    await window.keyboard.press('ControlOrMeta+End');
    await window.keyboard.type(' typed');
    const late = await suggest('Dune', revision);
    expect(late.isError).toBe(true);
    expect(late.content[0].text).toContain('has changed since it was read');
    await expect(card).toBeHidden();
  });

  await test.step('typing while the edit waits takes Apply away', async () => {
    const { markdown, revision } = await read();
    expect(markdown).toContain('typed');
    await suggest('Dune', revision);
    await expect(card.getByRole('button', { name: 'Apply' })).toBeVisible();
    await slide.click();
    await window.keyboard.type('more ');
    await expect(card).toContainText('This slide changed after');
    await expect(card.getByRole('button', { name: 'Apply' })).toBeHidden();
    await expect(slide).toContainText('typed');
  });
});

test('the card shows what the slide gets, and Take back gives the bytes of the file', async ({
  profile,
}) => {
  const stored = 'Port\r\n\r\nBay\r\n';
  const { window, read, suggest, slideFile } = await start(profile, stored);
  const card = cardOf(window);

  await test.step('the same text in another spelling is no edit', async () => {
    const { markdown, revision } = await read();
    expect(markdown).toBe(stored);
    const answer = await suggest('Port\n\n\nBay', revision);
    expect(answer.structuredContent?.status).toBe('unchanged');
    await expect(card).toBeHidden();
  });

  await test.step('the card has the spelling of the editor', async () => {
    const { revision } = await read();
    await suggest('__Harbor__ &amp; bay', revision);
    await expect(card).toContainText('**Harbor** & bay');
    await expect(card).not.toContainText('&amp;');
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect(slideOf(window)).toHaveText('Harbor & bay');
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe('**Harbor** & bay');
  });

  await test.step('Take back works after a visit to another slide', async () => {
    await chooseMoreTool(window, 'Add Slide');
    await expect(card.getByRole('button', { name: 'Take back' })).toBeHidden();
    await openSlide(window, 'Slide 1');
    await card.getByRole('button', { name: 'Take back' }).click();
    await expect(card).toBeHidden();
    await expect(slideOf(window)).toHaveText('PortBay');
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
  });

  await test.step('Undo of the editor gives the same bytes and goes no further', async () => {
    const undo = window
      .getByRole('toolbar')
      .getByRole('button', { name: 'Undo', exact: true });
    await suggest('Dune', (await read()).revision);
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect(slideOf(window)).toHaveText('Dune');
    await undo.click();
    await expect(card).toBeHidden();
    await expect(slideOf(window)).toHaveText('PortBay');
    await expect(undo).toBeDisabled();
    expect((await read()).markdown).toBe(stored);
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
  });
});

test('the card has no warning when the editor finds the targets of the animations', async ({
  profile,
}) => {
  const stored = `---
animations:
  - id: entry_a
    order: 1
    targetNodeKey: "42"
    directiveId: anim_a
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true
---

:::anim{#anim_a}
Low water
:::

Outro`;
  const { window, read, suggest, slideFile } = await start(profile, stored);
  const card = cardOf(window);
  const warning = /another way|changed after/;

  await test.step('after Apply, a save and another view', async () => {
    const { markdown, revision } = await read();
    expect(markdown).toBe(stored);
    await suggest(stored.replace('Low', 'High'), revision);
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect(slideOf(window)).toContainText('High water');
    await expect(card).toContainText('Not saved yet.');
    await expect(card).not.toContainText(warning);
    await save(window);
    // The editor wrote the key that the block has in this session.
    const saved = fs.readFileSync(slideFile, 'utf8');
    expect(saved).toContain('High water');
    expect(saved).toContain('targetNodeKey');
    expect(saved).not.toContain('"42"');
    await chooseMoreTool(window, 'Edit Markdown');
    await buttonOf(window, 'Back to editor').click();
    await expect(slideOf(window)).toContainText('High water');
    await expect(card).not.toContainText(warning);
  });

  await test.step('Take back gives the bytes of the file', async () => {
    await card.getByRole('button', { name: 'Take back' }).click();
    await expect(card).toBeHidden();
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
  });

  await test.step('what the author types still ends Take back', async () => {
    const { markdown, revision } = await read();
    await suggest(markdown.replace('Low', 'High'), revision);
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect(card).toContainText('Not saved yet.');
    await slideOf(window).getByText('Outro').click();
    await window.keyboard.type('more ');
    await expect(card).toContainText('changed after you applied');
    await expect(card.getByRole('button', { name: 'Take back' })).toBeHidden();
  });
});

test('Take back in Edit Markdown gives the bytes of the file, also when another view is saved', async ({
  profile,
}) => {
  // The steps together can take longer than the usual limit on a busy computer.
  test.slow();
  const stored = '__Port__\r\n\r\n- one\r\n- two\r\n';
  const { window, read, suggest, slideFile } = await start(profile, stored);
  const card = cardOf(window);
  const slide = slideOf(window);

  const takeBackInSource = async () => {
    await suggest('Lake', (await read()).revision);
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect(slide).toHaveText('Lake');
    await save(window);
    expect(fs.readFileSync(slideFile, 'utf8')).toBe('Lake');
    await chooseMoreTool(window, 'Edit Markdown');
    await expect(window.locator('.cm-content')).toHaveText('Lake');
    await card.getByRole('button', { name: 'Take back' }).click();
    await expect(card).toBeHidden();
    await expect(window.locator('.cm-content')).toContainText('__Port__');
  };

  for (const view of ['Back to editor', 'Preview']) {
    await test.step(`${view} before the save changes no byte`, async () => {
      await takeBackInSource();
      await buttonOf(window, view).click();
      if (view === 'Preview') {
        const lesson = window.getByRole('dialog', { name: 'Lesson preview' });
        await expect(lesson.getByText('Port', { exact: true })).toBeAttached();
        // The only slide passes the lesson at once, and that message takes the keys.
        await window.getByRole('button', { name: 'Keep reviewing' }).click();
        await lesson.getByRole('button', { name: 'Back to editor' }).click();
        // Preview returns to the source, where it was opened.
        await expect(sourceOf(window)).toContainText('__Port__');
      } else await expect(slide).toHaveText('Portonetwo');
      await save(window);
      expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
      if (view === 'Preview') await buttonOf(window, 'Back to editor').click();
    });
  }

  await test.step('words typed after Take back are saved from rich text', async () => {
    await takeBackInSource();
    await window.locator('.cm-content').click();
    await window.keyboard.press('ControlOrMeta+Home');
    await window.keyboard.type('In the source. ');
    await buttonOf(window, 'Back to editor').click();
    await expect(slide).toContainText('In the source. Port');
    await slide.getByText('two', { exact: true }).click();
    await window.keyboard.press('End');
    await window.keyboard.type(' in rich text');
    await save(window);
    const saved = fs.readFileSync(slideFile, 'utf8');
    expect(saved).toContain('In the source. **Port**');
    expect(saved).toContain('two in rich text');
  });
});

// A click into each of these can leave the Undo button without an effect. Most
// of them cannot be new on a slide, so the slide has them before the edit.
const fields: Record<string, string> = {
  tip: ':::tip{title="Tides"}\nInside\n:::',
  title: ':::tip{title="Inside"}\nLow water\n:::',
  'text effect': 'See :fx[Inside]{type="glow"} here',
  footnote: 'Word[^1]\n\n[^1]: Inside',
  'layout box':
    ':::layout{justifyContent="center" alignItems="center"}\nInside\n:::',
};

/** Applies a text with a field and puts the cursor into that field. */
async function applyAndClick(
  { window, read, suggest }: Awaited<ReturnType<typeof start>>,
  field: string,
) {
  const card = cardOf(window);
  await suggest(`Lake\n\n${field}\n\nOutro`, (await read()).revision);
  await card.getByRole('button', { name: 'Apply' }).click();
  await expect(card).toContainText('Applied to');
  await slideOf(window).getByText('Inside').last().click();
}

test('Take back works after a click in any field', async ({ profile }) => {
  const stored = ['__Port__', '- one\n- two', ...Object.values(fields), '']
    .join('\n\n')
    .replaceAll('\n', '\r\n');
  const app = await start(profile, stored);
  const card = cardOf(app.window);

  for (const [name, field] of Object.entries(fields)) {
    await test.step(`in a ${name}`, async () => {
      await applyAndClick(app, field);
      // The card looks at the slide again in this time.
      await app.window.waitForTimeout(700);
      await card.getByRole('button', { name: 'Take back' }).click();
      await expect(card).toBeHidden();
      await expect(slideOf(app.window)).toContainText('Portonetwo');
      expect((await app.read()).markdown).toBe(stored);
    });
  }
});

test('Take back never replaces what the author typed after Apply', async ({
  profile,
}) => {
  const app = await start(profile);
  const { window, read } = app;
  const card = cardOf(window);
  const slide = slideOf(window);
  const takeBack = card.getByRole('button', { name: 'Take back' });

  await test.step('it keeps the text of a field and says why', async () => {
    await applyAndClick(app, fields.tip);
    await window.keyboard.press('End');
    await window.keyboard.type(' typed');
    // Only the field has the new text while the cursor is in it.
    await takeBack.click();
    await expect(card).toContainText('changed after you applied');
    await expect(takeBack).toBeHidden();
    expect((await read()).markdown).toContain('Inside typed');
  });

  await test.step('it stays away when Undo took the typing back', async () => {
    await slide.getByText('Inside').last().click();
    await expect(async () => {
      await window.keyboard.press('ControlOrMeta+z');
      await expect(slide).not.toContainText('typed', { timeout: 300 });
    }).toPass();
    await expect(slide).toContainText('Lake');
    // The card looks at the slide again in this time.
    await window.waitForTimeout(700);
    await expect(takeBack).toBeHidden();
  });
});

test('Apply is for the edit, the slide and the file that the author saw', async ({
  profile,
}) => {
  const { window, read, suggest, slideFile } = await start(profile);
  const card = cardOf(window);
  const slide = slideOf(window);
  const apply = card.getByRole('button', { name: 'Apply' });
  const stored = fs.readFileSync(slideFile, 'utf8');

  await test.step('a press that began on an earlier edit does nothing', async () => {
    await suggest('First idea', (await read()).revision);
    const { revision } = await read();
    await apply.hover();
    await window.mouse.down();
    await suggest('Other idea', revision);
    await expect(card).toContainText('Other idea');
    await window.mouse.up();
    await expect(card).toContainText('replaced its earlier suggestion');
    // The button can be pressed after a moment, so nothing was applied.
    await expect(apply).toBeEnabled();
    await expect(slide).not.toContainText('idea');
  });

  await test.step('a new slide in the place of a deleted one is another slide', async () => {
    await chooseMoreTool(window, 'Add Slide');
    await expect(slide).toContainText('Slide');
    const { markdown, revision } = await read();
    await suggest('For the second slide', revision);
    await expect(apply).toBeEnabled();
    await chooseMoreTool(window, 'Delete Slide');
    await window
      .getByRole('dialog', { name: 'Delete Slide' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await chooseMoreTool(window, 'Add Slide');
    await expect.poll(async () => (await read()).markdown).toBe(markdown);
    await expect(card).toContainText('This slide changed after');
    await expect(apply).toBeHidden();
    await openSlide(window, 'Slide 1');
    await save(window);
  });

  await test.step('a file saved in Project Files ends the edit', async () => {
    await suggest('Harbor and bay', (await read()).revision);
    await expect(apply).toBeEnabled();
    await writeFile(window, slideFile, 'Slide', 'Typed in the file');
    await buttonOf(window, 'Course outline').click();
    await expect(slide).toHaveText('Typed in the file');
    await expect(card).toContainText('This slide changed after');
    await expect(apply).toBeHidden();
    expect(fs.readFileSync(slideFile, 'utf8')).not.toBe(stored);
  });
});

/**
 * Holds the next removal of a file in the main process, as a slow disk can.
 * @param error What the removal then fails with.
 */
async function holdRemoval(app: ElectronApplication, error?: string) {
  await app.evaluate(({ ipcMain }, failure) => {
    // Electron has no public way to replace a handler and still call it.
    const handlers: unknown = Reflect.get(ipcMain, '_invokeHandlers');
    if (!(handlers instanceof Map)) {
      throw new Error('Electron no longer keeps its handlers in a map.');
    }
    const remove: unknown = handlers.get('fs:rm');
    if (typeof remove !== 'function') {
      throw new Error('The app has no handler for "fs:rm".');
    }
    const held = { hasStarted: false, finish: (): void => undefined };
    const gate = new Promise<void>((resolve) => (held.finish = resolve));
    handlers.set('fs:rm', async (...args: unknown[]) => {
      handlers.set('fs:rm', remove);
      held.hasStarted = true;
      await gate;
      if (failure) throw new Error(failure);
      return remove(...args);
    });
    Object.assign(globalThis, { held });
  }, error);
  const ask = (step: 'hasStarted' | 'finish') =>
    app.evaluate((_electron, name) => {
      const held: unknown = Reflect.get(globalThis, 'held');
      if (typeof held !== 'object' || held === null) {
        throw new Error('No removal is held in the main process.');
      }
      const value: unknown = Reflect.get(held, name);
      if (typeof value === 'function') value();
      return value === true;
    }, step);
  return {
    hasStarted: () =>
      expect
        .poll(() => ask('hasStarted'), { message: 'A file is being removed.' })
        .toBe(true),
    finish: () => ask('finish'),
  };
}

/** Starts to rename or delete a file in Project Files. */
async function changeInTree(
  window: Page,
  name: string,
  change: 'rename' | 'delete',
) {
  await window.getByRole('tree').getByText(name, { exact: true }).click({
    button: 'right',
  });
  const menu = window.getByRole('menu');
  if (change === 'rename') {
    await menu.getByTestId('EditIcon').click();
    await menu.getByRole('textbox').fill('moved.md');
    await menu.getByRole('textbox').press('Enter');
  } else {
    await menu.getByTestId('DeleteIcon').click();
    await menu.getByTestId('CheckIcon').click();
  }
}

for (const change of ['rename', 'delete'] as const) {
  test(`Apply goes away when a ${change} of the file ends after the read`, async ({
    profile,
  }) => {
    const { app, window, read, suggest, slideFile } = await start(
      profile,
      'Port',
    );
    const card = cardOf(window);
    await buttonOf(window, 'Project Files').click();
    await openFileFolders(window, 'coast', 'introduction');

    // Both changes remove the file last.
    const removal = await holdRemoval(app);
    await changeInTree(window, 'slide-1.md', change);
    await removal.hasStarted();
    await window.keyboard.press('Escape');
    await buttonOf(window, 'Course outline').click();
    await expect(slideOf(window)).toHaveText('Port');
    await suggest('Harbor', (await read()).revision);
    await expect(card.getByRole('button', { name: 'Apply' })).toBeVisible();

    await removal.finish();
    await expect.poll(() => fs.existsSync(slideFile)).toBe(false);
    await expect(card).toContainText('This slide changed after');
    await expect(card.getByRole('button', { name: 'Apply' })).toBeHidden();
  });
}

for (const error of [undefined, 'Disk busy']) {
  test(`the card stays when a delete of another file ${error ? 'fails' : 'ends'} after the read`, async ({
    profile,
  }) => {
    const { app, window, read, suggest, slideFile } = await start(
      profile,
      'Port',
    );
    const card = cardOf(window);
    const apply = card.getByRole('button', { name: 'Apply' });
    const takeBack = card.getByRole('button', { name: 'Take back' });

    /** Deletes a file, and does some work on the slide before that ends. */
    const during = async (name: string, work: () => Promise<void>) => {
      const file = path.join(profile.projects, 'first', name);
      await buttonOf(window, 'Project Files').click();
      const removal = await holdRemoval(app, error);
      await changeInTree(window, name, 'delete');
      await removal.hasStarted();
      await window.keyboard.press('Escape');
      await buttonOf(window, 'Course outline').click();
      await expect(slideOf(window)).toHaveText('Port');
      await suggest('Harbor', (await read()).revision);
      await work();

      await removal.finish();
      await expect.poll(() => fs.existsSync(file)).toBe(Boolean(error));
      // The card is compared with the slide twice a second.
      await window.waitForTimeout(3_000);
      expect(fs.existsSync(file)).toBe(Boolean(error));
    };

    await test.step('while it waits', async () => {
      await during('notes.txt', () => expect(apply).toBeEnabled());
      await expect(card).toContainText('Your slide has not changed.');
      await apply.click();
      await expect(slideOf(window)).toHaveText('Harbor');
      await takeBack.click();
      await expect(slideOf(window)).toHaveText('Port');
      // Project Files opens only after a save.
      await save(window);
    });

    await test.step('after Apply', async () => {
      await during('plan.txt', async () => {
        await apply.click();
        await expect(slideOf(window)).toHaveText('Harbor');
      });
      await takeBack.click();
      await expect(card).toBeHidden();
      await expect(slideOf(window)).toHaveText('Port');
      await save(window);
      expect(fs.readFileSync(slideFile, 'utf8')).toBe('Port');
    });
  });
}

test('the assistant reads a slide that the editor cannot show, and the author corrects its file', async ({
  profile,
}) => {
  const stored = 'A walk around the lake\n';
  const { window, read, suggest, slideFile } = await start(profile, stored);
  await chooseMoreTool(window, 'Edit Markdown');
  await expect(sourceOf(window)).toContainText('A walk around the lake');
  await failRichText(window);

  const { markdown, revision, problem } = await read();
  expect(markdown).toBe(stored);
  expect(revision).toBeUndefined();
  expect(problem).toContain('in Project Files');
  const { isError, content } = await suggest('A walk', 'one');
  expect(isError).toBe(true);
  expect(content[0].text).toContain('correct its text');
  await expect(cardOf(window)).toBeHidden();
  expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);

  await writeFile(window, slideFile, 'lake', 'A walk around the bay');
  await buttonOf(window, 'Course outline').click();
  await expect(slideOf(window)).toHaveText('A walk around the bay');
  const corrected = await read();
  expect(corrected.problem).toBeUndefined();
  await suggest('A walk to the bay', corrected.revision);
  await expect(cardOf(window)).toBeVisible();
});

test('a stored header that refers to itself is kept, and an edit of the assistant corrects it', async ({
  profile,
}) => {
  // The value refers to itself, so it has no end.
  const stored = '---\nroute: &route [*route]\n---\n\nA walk around the lake\n';
  const { window, read, suggest, slideFile } = await start(profile, stored);

  await expect(window.getByText(refused)).toBeVisible();
  await expect(
    window.getByText('The header "route" refers to itself'),
  ).toBeVisible();
  const { markdown, revision, problem } = await read();
  expect(markdown).toBe(stored);
  expect(problem).toBeUndefined();

  await suggest('---\nroute: lake\n---\n\nA walk around the lake', revision);
  await expect(cardOf(window)).toContainText('Your slide has not changed.');
  expect(fs.readFileSync(slideFile, 'utf8')).toBe(stored);
  await buttonOf(window, 'Apply').click();
  await expect(slideOf(window)).toHaveText('A walk around the lake');
  await expect(window.getByText(refused)).toBeHidden();
});

test('an edit with a header that refers to itself is refused, and can be corrected', async ({
  profile,
}) => {
  const { window, read, suggest } = await start(profile);
  const { revision } = await read();
  const textWith = (route: string) =>
    `---\nroute: ${route}\n---\n\nA walk around the lake`;
  const refused = await suggest(textWith('&route [*route]'), revision);
  expect(refused.isError).toBe(true);
  expect(refused.content[0].text).toContain(
    'The header "route" refers to itself',
  );
  await expect(cardOf(window)).toBeHidden();
  await expect(slideOf(window)).toBeVisible();

  const corrected = await suggest(
    textWith('&route [lake]\nback: *route'),
    revision,
  );
  expect(corrected.isError).toBeFalsy();
  await buttonOf(window, 'Apply').click();
  await expect(slideOf(window)).toHaveText('A walk around the lake');
});

test('an edit waits for a field, for typing and for a save that worked', async ({
  profile,
}) => {
  // The steps together can take longer than the usual limit on a busy computer.
  test.slow();
  const quiz = {
    title: 'Lake quiz',
    cmi5QuizId: 'lake',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'completed-and-passed',
    questions: [
      {
        question: 'Which lake is in Italy?',
        type: 'freeResponse',
        cmi5QuestionId: 'q1',
        typeAttributes: { correctAnswer: 'Como', grading: 'exact' },
      },
    ],
  };
  const stored = `Port\n\n:::quiz\n\`\`\`json\n${JSON.stringify(quiz)}\n\`\`\`\n:::\n`;
  const { window, read, suggest, slideFile } = await start(profile, stored);
  const card = cardOf(window);
  const slide = slideOf(window);
  const apply = card.getByRole('button', { name: 'Apply' });
  const score = slide.getByTestId('field-passingScore');

  await test.step('a change in the quiz is saved as the editor writes it', async () => {
    await slide.getByRole('button', { name: 'Quiz settings' }).click();
    await score.fill('85');
    await expect.poll(async () => (await read()).markdown).toContain('85');
    await save(window);
  });
  const saved = fs.readFileSync(slideFile, 'utf8');

  await test.step('a field that cannot be saved stops Apply and stays', async () => {
    await suggest('Harbor and bay', (await read()).revision);
    await score.fill('101');
    await apply.click();
    await expect(card).toContainText('is not finished');
    await expect(score).toHaveValue('101');
    await expect(slide).toContainText('Port');
    await score.fill('90');
    await expect(card).toContainText('This slide changed after');
  });

  await test.step('typing after the press stops Apply and stays', async () => {
    await suggest('Harbor and bay', (await read()).revision);
    await expect(apply).toBeEnabled();
    await slide.getByText('Port', { exact: true }).click();
    await window.keyboard.press('End');
    // Both happen at once, before the editor has collected its fields.
    await apply.evaluate((button: HTMLElement) => {
      const field = document.activeElement as HTMLElement;
      button.click();
      field.focus();
      document.execCommand('insertText', false, ' typed');
    });
    await expect(card).toContainText('This slide changed after');
    await expect(slide).toContainText('Port typed');
    await expect(score).toHaveValue('90');
  });

  await test.step('an edit is unsaved until a save has worked', async () => {
    await suggest('Harbor and bay', (await read()).revision);
    await apply.click();
    await expect(slide).toHaveText('Harbor and bay');
    const folder = path.dirname(slideFile);
    fs.chmodSync(slideFile, 0o400);
    fs.chmodSync(folder, 0o500);
    const dialog = window.getByRole('dialog');
    try {
      await buttonOf(window, 'Save Files').click();
      await expect(
        window.getByRole('button', { name: 'Saving', exact: true }),
      ).toBeHidden();
      await expect(dialog.getByRole('alert').first()).toBeVisible();
    } finally {
      fs.chmodSync(folder, 0o700);
      fs.chmodSync(slideFile, 0o600);
    }
    // The open dialog hides the card from role queries.
    await expect(window.getByText('Not saved yet.')).toBeVisible();
    expect(fs.readFileSync(slideFile, 'utf8')).toBe(saved);

    await dialog
      .getByRole('button', { name: 'Try again', exact: true })
      .press('Enter');
    await expect(dialog).toBeHidden();
    await expect(card).not.toContainText('Not saved yet.');
    expect(fs.readFileSync(slideFile, 'utf8')).toBe('Harbor and bay');
  });
});

test('an edit that comes while the panel is hidden waits on the slide', async ({
  profile,
}) => {
  const { window, read, suggest } = await start(profile);
  const { markdown, revision } = await read();
  // A tooltip under the resting pointer would cover the next button.
  const pointAway = () => window.mouse.move(0, 0);
  await pointAway();
  await buttonOf(window, 'Hide AI Tools').click();
  await expect(window.locator('.xterm')).toBeHidden();

  await suggest(`${markdown}\nA quiet bay.\n`, revision);

  const bar = window.getByRole('group', { name: 'Suggested change' });
  await expect(bar).toBeVisible();
  await expect(cardOf(window)).toBeHidden();
  await expect(bar).toContainText('1 suggested change');
  await expect(shownEdit(window)).toContainText('A quiet bay.');

  await pointAway();
  await buttonOf(window, 'AI Tools, 1 suggested edit').click();
  await expect(cardOf(window)).toContainText('A quiet bay.');
  await expect(bar).toBeHidden();
  await expect(shownEdit(window)).toBeHidden();
  await expect(slideOf(window)).not.toContainText('A quiet bay.');

  await pointAway();
  await buttonOf(window, 'Hide AI Tools').click();
  await buttonOf(bar, 'Apply').click();
  await expect(slideOf(window)).toContainText('A quiet bay.');
  await expect(bar).toBeHidden();
});

test('a slide shows what an edit would change, and Decline leaves it as it was', async ({
  profile,
}) => {
  // The editor writes the title, the picture and the table in another way.
  const stored = `Harbor
======

![Map](./map.png)

| Tide | Time |
| --- | --- |
| low | six |

${'A boat comes in.\n\n'.repeat(20)}The last boat leaves at nine.
`;
  const { window, read, suggest } = await start(profile, stored);
  const slide = slideOf(window);
  await window.mouse.move(0, 0);
  await buttonOf(window, 'Hide AI Tools').click();
  await slide.getByText('The last boat').click();
  await window.keyboard.press('End');
  await window.keyboard.type(' Or');
  const { markdown, revision } = await read();

  // The editor stores the table as HTML, and only the text of a cell changes.
  await suggest(markdown.replace('low', 'high\u202e'), revision);
  const bar = window.getByRole('group', { name: 'Suggested change' });
  const edit = shownEdit(window);
  await expect(bar).toContainText('1 suggested change');
  // A character that nobody sees is written out.
  await expect(
    edit.getByRole('cell', { name: 'Removed low Added high[U+202E]' }),
  ).toBeVisible();
  await expect(edit.getByText("isn't visible on the slide")).toBeHidden();
  await window.keyboard.type('lost');
  await edit.getByText('Time', { exact: true }).dblclick();

  await buttonOf(bar, 'Decline').click();
  await expect(edit).toBeHidden();
  // The author goes on at the same place.
  await expect(slide.getByText('The last boat')).toBeInViewport();
  await window.keyboard.type(' later.');
  await expect(
    slide.getByText('The last boat leaves at nine. Or later.', { exact: true }),
  ).toBeVisible();
  await expect(slide).not.toContainText('high');
});

test('Apply waits until every new diagram of an edit is drawn', async ({
  profile,
}) => {
  const { window, read, suggest } = await start(
    profile,
    `Harbor\n\n${'A boat comes in.\n\n'.repeat(40)}`,
  );
  await buttonOf(window, 'Hide AI Tools').click();
  const { markdown, revision } = await read();
  const apply = buttonOf(
    window.getByRole('group', { name: 'Suggested change' }),
    'Apply',
  );
  // Counts the diagrams without a picture at the moment that Apply goes on.
  const early = window.evaluate(
    () =>
      new Promise<number>((done) => {
        new MutationObserver((_, observer) => {
          const slide = document.querySelector(
            '[aria-label="Suggested slide"]',
          );
          const button = Array.from(document.querySelectorAll('button')).find(
            ({ textContent }) => textContent === 'Apply',
          );
          if (!slide || !button || button.disabled) return;
          observer.disconnect();
          const places = slide.querySelectorAll('[role="img"]');
          done(
            Array.from(places).filter((place) => !place.querySelector('svg'))
              .length,
          );
        }).observe(document.body, {
          attributes: true,
          childList: true,
          subtree: true,
        });
      }),
  );
  const diagram = (text: string) => `\n\n\`\`\`mermaid\n${text}\n\`\`\`\n`;
  await suggest(
    `High tide${diagram('graph TD\n  A --> B')}${markdown.trim()}${diagram('graph TD\n  C --> D')}${diagram('graph TD\n  E -->')}`,
    revision,
  );
  await expect(apply).toBeEnabled();
  expect(await early).toBe(0);
  // One that cannot be drawn shows its text.
  await expect(
    shownEdit(window).getByRole('code').filter({ hasText: 'E -->' }),
  ).toBeVisible();
});
