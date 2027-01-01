import { workspaceRoot } from '@nx/devkit';
import { expect, type Locator, Page, test } from './support/test';
import { build, type Plugin } from 'esbuild';
import { resolve } from 'node:path';

// The panels open only in the desktop app, so the real components are loaded
// here inside the shell's theme, on a page that does not load the editor.
const outsideEditor = '/assets/plugins.json';

/**
 * The panel uses a few parts of the two shared libraries, whose whole index
 * needs more than a small bundle can load.
 */
const sharedParts: Record<string, string[]> = {
  '@rapid-cmi5/ui': [
    'packages/ui/src/lib/cmi5/mdx/plugins/diff-source/changedLines.ts',
    'packages/ui/src/lib/cmi5/mdx/plugins/diff-source/hiddenCharacters.ts',
    'packages/ui/src/lib/modals/ModalDialog.tsx',
    'packages/ui/src/lib/layout/PanelTitle.tsx',
    'packages/ui/src/lib/inputs/buttons/ToolButton.tsx',
    'packages/ui/src/lib/styles/theme/tokens.ts',
    'packages/ui/src/lib/styles/theme/controls.ts',
    'packages/ui/src/lib/styles/theme/workspace.ts',
  ],
  '@rapid-cmi5/react-editor': [
    'packages/rapid-cmi5/src/lib/app/BrandArtwork.tsx',
    'packages/rapid-cmi5/src/lib/app/shellLayout.ts',
    'packages/rapid-cmi5/src/lib/app/KeptPanel.tsx',
  ],
};
const loadSharedParts: Plugin = {
  name: 'shared-parts',
  setup({ onLoad, onResolve }) {
    onResolve({ filter: /^@rapid-cmi5\/(ui|react-editor)$/ }, ({ path }) => ({
      path,
      namespace: 'shared-parts',
    }));
    onLoad({ filter: /.*/, namespace: 'shared-parts' }, ({ path }) => ({
      contents: sharedParts[path]
        .map((file) => `export * from '${resolve(workspaceRoot, file)}';`)
        .join('\n'),
      resolveDir: workspaceRoot,
    }));
  },
};

async function openPanel(
  page: Page,
  panel: string,
  mode: string,
  {
    props = '',
    started = {},
    beforeStarted = '',
    inShell = false,
  }: {
    props?: string;
    started?: object;
    /** Code that runs before a start answers. */
    beforeStarted?: string;
    inShell?: boolean;
  } = {},
) {
  await page.goto(outsideEditor);
  await page.addStyleTag({
    path: 'apps/rapid-cmi5-electron-frontend/src/styles.css',
  });
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { ProductThemeProvider } from '../../../../packages/ui/src/lib/styles/theme/ProductThemeProvider';
        import { useState } from 'react';
        import { Panel as Part, PanelGroup } from 'react-resizable-panels';
        import { KeptPanel } from '@rapid-cmi5/react-editor';
        import Panel from '../../src/app/components/terminal/${panel}';
        window.stoppedPrograms = [];
        window.sizes = [];
        window.listeners = { data: new Set(), exit: new Set() };
        const listenTo = (list) => (listener) => {
          list.add(listener);
          return () => list.delete(listener);
        };
        const listen = () => () => undefined;
        window.startedPrograms = [];
        const sessionOf = (program) => ({
          start: async () => {
            window.startedPrograms.push(program);
            const sessionId = program + window.startedPrograms.length;
            ${beforeStarted}
            return { sessionId, ...${JSON.stringify(started)} };
          },
          input: async () => undefined,
          resize: async (_id, cols) => window.sizes.push(cols),
          stop: async (id) => window.stoppedPrograms.push(id),
          onData: listenTo(window.listeners.data),
          onExit: listenTo(window.listeners.exit),
          onError: listen,
        });
        Object.assign(window, {
          terminalApi: sessionOf('terminal'),
          claudeApi: sessionOf('claude'),
          codexApi: sessionOf('codex'),
        });
        document.body.innerHTML = '<div id="panel" style="height: 300px"></div>';
        // The panel beside the editor, as the app shows it.
        function Shell() {
          const [open, setOpen] = useState(false);
          return (
            <>
              <button onClick={() => setOpen(!open)}>Toggle</button>
              <PanelGroup direction="horizontal" style={{position:"relative"}}>
                <Part>
                  <input aria-label="Title" />
                  <div aria-label="Slide" role="textbox" data-slide-mark="1"
                    contentEditable suppressContentEditableWarning />
                </Part>
                <KeptPanel label="AI Tools" open={open} direction="horizontal"
                  defaultSize={40} minSize={18} maxSize={55}>
                  <Panel open={open} onClose={() => setOpen(false)}
                    onOpenChange={setOpen} showFloatingButton={false}
                    onThinkingChange={(now) => (window.isWorking = now)}
                    ${props} />
                </KeptPanel>
              </PanelGroup>
            </>
          );
        }
        createRoot(document.getElementById('panel')).render(
          <ProductThemeProvider preference="${mode}">
            {${inShell} ? <Shell /> : (
              <Panel open showFloatingButton={false} ${props} />
            )}
          </ProductThemeProvider>,
        );
      `,
      loader: 'tsx',
      resolveDir: __dirname,
    },
    bundle: true,
    plugins: [loadSharedParts],
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'automatic',
    outdir: 'panel',
    write: false,
  });
  for (const file of bundle.outputFiles) {
    if (file.path.endsWith('.css')) {
      await page.addStyleTag({ content: file.text });
    } else {
      await page.addScriptTag({ content: file.text });
    }
  }
}

/** What openPanel recorded, and its way to act as the program. */
interface Recorded {
  startedPrograms: string[];
  stoppedPrograms: string[];
  sizes: number[];
  isWorking: boolean;
  listeners: Record<'data' | 'exit', Set<(payload: object) => void>>;
}
/** Reads one record. The page is typed without them, because only this spec adds them. */
const recorded = <Name extends keyof Recorded>(page: Page, name: Name) =>
  page.evaluate((key) => (window as unknown as Recorded)[key], name) as Promise<
    Recorded[Name]
  >;
const startedPrograms = (page: Page) => recorded(page, 'startedPrograms');
const stoppedPrograms = (page: Page) => recorded(page, 'stoppedPrograms');
const tell = (page: Page, event: 'data' | 'exit', payload: object) =>
  page.evaluate(
    ([name, sent]) => {
      const { listeners } = window as unknown as Recorded;
      for (const listener of listeners[name]) listener(sent);
    },
    [event, payload] as const,
  );

for (const used of [null, 'claude', 'codex']) {
  test(`AI Tools opens Codex alone when ${used ?? 'nothing'} was used last`, async ({
    page,
  }) => {
    await page.goto(outsideEditor);
    await page.addStyleTag({
      path: 'apps/rapid-cmi5-electron-frontend/src/styles.css',
    });
    await page.evaluate((mode) => {
      if (mode) localStorage.setItem('codingAgents.mode', mode);
    }, used);

    await openPanel(page, 'CodingAgentsPanel', 'light');

    await expect.poll(() => startedPrograms(page)).toEqual(['codex']);
    await expect(page.getByRole('heading')).toHaveText(['AI Tools', 'Codex']);
    const buttons = page.getByRole('button');
    await expect(buttons).toHaveText(['', 'End']);
    await expect(buttons.first()).toHaveAccessibleName('Hide AI Tools');
    await expect(page.locator('.xterm')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('AI Tools can offer two assistants and starts one when it is opened', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', {
    props: "assistants={['claude', 'codex']}",
  });
  await expect.poll(() => startedPrograms(page)).toEqual(['claude']);

  await page.getByRole('button', { name: 'Codex' }).click();

  await expect.poll(() => startedPrograms(page)).toEqual(['claude', 'codex']);
});

test('AI Tools says why a session runs without the tools of the app', async ({
  page,
}) => {
  const problem = 'This session runs without the tools of RapidCMI5.';
  await openPanel(page, 'CodingAgentsPanel', 'light', {
    started: { tools: 'unavailable', problem },
  });

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('The assistant cannot see your slides.');
  await expect(alert).toContainText(problem);
  // The terminal keeps the rest of the panel, below the sentence.
  const [above, terminal] = await Promise.all(
    [alert, page.locator('.xterm')].map((part) => part.boundingBox()),
  );
  expect(terminal?.y).toBeGreaterThanOrEqual(
    (above?.y ?? 0) + (above?.height ?? 0),
  );
  expect(terminal?.height).toBeGreaterThan(100);
});

const toggle = (page: Page) =>
  page.getByRole('button', { name: 'Toggle' }).click();
const panelWidth = (page: Page) =>
  page
    .locator('[data-panel]')
    .last()
    .evaluate((panel) => Math.round(panel.getBoundingClientRect().width));

for (const [panel, program] of [
  ['CodingAgentsPanel', 'codex'],
  ['TerminalPanel', 'terminal'],
]) {
  test(`${panel} keeps its session, output and width while it is hidden`, async ({
    page,
  }) => {
    await openPanel(page, panel, 'light', { inShell: true });
    expect(await startedPrograms(page)).toEqual([]);

    await toggle(page);
    await expect(page.locator('.xterm')).toBeVisible();
    const terminal = page.locator('.xterm textarea');
    await expect(terminal).toBeFocused();
    const handle = page.locator('[data-panel-resize-handle-id]');
    const first = await panelWidth(page);
    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => panelWidth(page)).toBeGreaterThan(first);
    const chosen = await panelWidth(page);

    await terminal.focus();
    await page.getByRole('button', { name: 'Hide' }).click();
    await expect(page.locator('.xterm')).toBeHidden();
    await expect(page.getByRole('button')).toHaveText(['Toggle']);
    await expect(page.getByRole('button', { name: 'Toggle' })).toBeFocused();
    expect(await panelWidth(page)).toBe(0);

    await tell(page, 'data', { sessionId: `${program}1`, data: 'while away' });
    // The window can change its size while the panel is hidden.
    await page.setViewportSize({ width: 1000, height: 600 });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await toggle(page);

    await expect(page.locator('.xterm-rows')).toContainText('while away');
    expect(await panelWidth(page)).toBe(chosen);
    await expect(terminal).toBeFocused();
    expect(Math.min(...(await recorded(page, 'sizes')))).toBeGreaterThan(20);
    expect(await startedPrograms(page)).toEqual([program]);
    expect(await stoppedPrograms(page)).toEqual([]);
  });

  test(`${panel} restores a selection only while the slide text is unchanged`, async ({
    page,
  }) => {
    await openPanel(page, panel, 'light', { inShell: true });
    const slide = page.getByRole('textbox', { name: 'Slide' });
    await slide.fill('Open harbor');
    for (const changed of [false, true]) {
      await slide.press('End');
      await slide.press('Control+Shift+ArrowLeft');
      const selected = () =>
        page.evaluate(() => window.getSelection()?.toString());
      expect(await selected()).toBe('harbor');
      await toggle(page);
      await expect(page.locator('.xterm textarea')).toBeFocused();
      if (changed) await slide.evaluate((element) => element.append(' today'));
      await page.getByRole('button', { name: 'Hide' }).click();
      if (changed) {
        await expect(
          page.getByRole('button', { name: 'Toggle' }),
        ).toBeFocused();
      } else {
        await expect(slide).toBeFocused();
        expect(await selected()).toBe('harbor');
      }
    }
  });

  for (const last of ['Toggle', 'Slide', 'Title']) {
    test(`${panel} returns typing to the last selection after ${last}`, async ({
      page,
    }) => {
      await openPanel(page, panel, 'light', { inShell: true });
      const slide = page.getByRole('textbox', { name: 'Slide' });
      const title = page.getByRole('textbox', { name: 'Title' });
      await slide.fill('Open harbor');
      await slide.press('End');
      await slide.press('Control+Shift+ArrowLeft');
      await toggle(page);
      await expect(page.locator('.xterm textarea')).toBeFocused();
      if (last === 'Toggle') await toggle(page);
      else {
        if (last === 'Title') await title.fill('Title');
        else {
          await slide.press('Home');
          await slide.press('Shift+ArrowRight');
        }
        await page.getByRole('button', { name: 'Hide' }).click();
      }
      await expect(last === 'Title' ? title : slide).toBeFocused({
        timeout: 2000,
      });
      await page.keyboard.type('X');
      if (last === 'Title') await expect(title).toHaveValue('TitleX');
      await expect(slide).toHaveText(
        last === 'Title'
          ? 'Open harbor'
          : last === 'Slide'
            ? 'Xpen harbor'
            : 'Open X',
      );
    });
  }

  for (const name of ['Title', 'Slide']) {
    test(`${panel} leaves the focus in the field ${name} that was chosen meanwhile`, async ({
      page,
    }) => {
      await openPanel(page, panel, 'light', { inShell: true });
      const field = page.getByRole('textbox', { name, exact: true });
      // Both in one step, so that the field is chosen before the terminal is ready.
      await field.evaluate((element) => {
        document.querySelector<HTMLElement>('button')?.click();
        element.focus();
      });
      await expect(page.locator('.xterm')).toBeVisible();
      // The terminal takes the focus only after the panel has moved in.
      await page.waitForTimeout(600);
      await expect(field).toBeFocused();
    });
  }

  test(`${panel} starts again after its program ended`, async ({ page }) => {
    await openPanel(page, panel, 'light', { inShell: true });
    await toggle(page);
    await expect.poll(() => startedPrograms(page)).toHaveLength(1);
    await tell(page, 'exit', { sessionId: `${program}1`, code: 0 });
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect.poll(() => startedPrograms(page)).toHaveLength(2);

    await page.getByRole('button', { name: 'Hide' }).click();
    await tell(page, 'exit', { sessionId: `${program}2`, code: 0 });
    expect(await startedPrograms(page)).toHaveLength(2);
    await toggle(page);
    await expect.poll(() => startedPrograms(page)).toHaveLength(3);
    await expect(
      page.getByRole('button', { name: 'Start again' }),
    ).toBeHidden();
  });
}

test('End asks first, and then stops the session and hides the panel', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', { inShell: true });
  await toggle(page);
  await expect(page.locator('.xterm textarea')).toBeFocused();
  const end = page.getByRole('button', { name: 'End', exact: true });
  const question = page.getByRole('dialog', {
    name: 'End the Codex session?',
  });
  for (const leave of [
    () => page.keyboard.press('Escape'),
    () => page.getByRole('button', { name: 'Cancel' }).click(),
  ]) {
    await end.click();
    await expect(question).toContainText('Your slides stay as they are.');
    await leave();
    await expect(question).toBeHidden();
    await expect(end).toBeFocused();
  }
  expect(await stoppedPrograms(page)).toEqual([]);

  await end.click();
  await page.getByRole('button', { name: 'End session' }).click();
  await expect.poll(() => stoppedPrograms(page)).toEqual(['codex1']);
  await expect(page.locator('.xterm')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Toggle' })).toBeFocused();
  expect(await startedPrograms(page)).toEqual(['codex']);

  await toggle(page);
  await expect.poll(() => startedPrograms(page)).toEqual(['codex', 'codex']);

  // The question goes away when there is nothing left to end.
  await end.click();
  await expect(question).toBeVisible();
  await tell(page, 'exit', { sessionId: 'codex2', code: 0 });
  await expect(question).toBeHidden();
  await expect(page.locator('.xterm')).toBeVisible();
});

test('AI Tools says that Codex is missing, and tries again', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', { inShell: true });
  await toggle(page);
  await expect.poll(() => startedPrograms(page)).toHaveLength(1);
  await expect(page.getByRole('status').first()).toHaveText(
    'Codex is running.',
  );
  await tell(page, 'exit', { sessionId: 'codex1', code: 127, isMissing: true });
  await expect(page.getByText('npm install -g @openai/codex')).toBeHidden();
  await page.getByText('Installation instructions').click();
  await expect(page.getByText('npm install -g @openai/codex')).toBeVisible();
  await expect(page.getByRole('status').first()).toHaveText(
    'Codex is not installed on this computer.',
  );

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => startedPrograms(page)).toHaveLength(2);
  await expect(page.getByText('npm install')).toBeHidden();
});

test('AI Tools says that Codex is missing when its start is refused', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', {
    beforeStarted: "throw new Error('codex could not be found');",
  });
  await expect(page.getByText('npm install -g @openai/codex')).toBeHidden();
  await page.getByText('Installation instructions').click();
  await expect(page.getByText('npm install -g @openai/codex')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('End cancels a start that has not answered yet', async ({ page }) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', {
    beforeStarted: 'await new Promise(() => undefined);',
    inShell: true,
  });
  await toggle(page);
  await expect.poll(() => startedPrograms(page)).toEqual(['codex']);

  await page.getByRole('button', { name: 'End', exact: true }).click();
  await page.getByRole('button', { name: 'End session' }).click();

  // An empty ID stands for the start that has none yet.
  await expect.poll(() => stoppedPrograms(page)).toEqual(['']);
});

test('a session without the tools is replaced only after the question', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', {
    started: { tools: 'unavailable', problem: 'No tools.' },
  });
  await page.getByRole('button', { name: 'Try again' }).click();
  expect(await stoppedPrograms(page)).toEqual([]);
  await page.getByRole('button', { name: 'End session' }).click();
  await expect.poll(() => stoppedPrograms(page)).toEqual(['codex1']);
  await expect.poll(() => startedPrograms(page)).toEqual(['codex', 'codex']);

  // A session that has ended needs no question.
  const tryAgain = page.getByRole('button', { name: 'Try again' });
  await expect(tryAgain).toBeVisible();
  await tell(page, 'exit', { sessionId: 'codex2', code: 0 });
  await tryAgain.click();
  await expect.poll(() => startedPrograms(page)).toHaveLength(3);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('Codex counts as working for a moment after its output, also hidden', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', { inShell: true });
  await toggle(page);
  await expect.poll(() => startedPrograms(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Hide' }).click();
  expect(await recorded(page, 'isWorking')).toBe(false);
  await tell(page, 'data', { sessionId: 'codex1', data: '.' });
  await expect.poll(() => recorded(page, 'isWorking')).toBe(true);
  await expect.poll(() => recorded(page, 'isWorking')).toBe(false);
});

for (const mode of ['light', 'dark']) {
  test(`a long suggested edit leaves its buttons and the terminal in view in ${mode}`, async ({
    page,
  }) => {
    await openPanel(page, 'CodingAgentsPanel', mode, {
      props: `suggestedEdit={{
        kind: 'slide', id: 'one', slideTitle: 'Harbor', state: 'waiting',
        before: 'Port\\nend', after: 'Shore <b>bay</b>\\n'.repeat(200) + 'end',
        hasReplacedEarlier: true, canApply: true,
        isUnsaved: false, canUndo: false,
        apply: () => window.startedPrograms.push('applied'),
        undo: () => undefined, close: () => undefined,
      }}`,
    });

    const card = page.getByRole('region', { name: 'Suggested edit' });
    await expect(card).toContainText('Port');
    await expect(card).toContainText('Shore <b>bay</b>');
    // The line that stays is only in the whole text, which is folded.
    await expect(
      card.locator('pre:visible').filter({ hasText: 'end' }),
    ).toHaveCount(0);
    const apply = card.getByRole('button', { name: 'Apply' });
    const claim = card.getByText('until you press Apply');
    // A short wide panel, then the narrow column of a small window.
    for (const [width, height] of [
      [1200, 300],
      [220, 500],
    ]) {
      await page.setViewportSize({ width, height });
      await page
        .locator('#panel')
        .evaluate((panel, to) => (panel.style.height = `${to}px`), height);
      const [button, terminal, sentence] = await Promise.all(
        [apply, page.locator('.xterm'), claim].map((part) =>
          part.boundingBox(),
        ),
      );
      const bottomOf = (box: typeof button) =>
        (box?.y ?? 0) + (box?.height ?? 0);
      expect(bottomOf(sentence)).toBeLessThanOrEqual(button?.y ?? 0);
      expect(bottomOf(button)).toBeLessThanOrEqual(terminal?.y ?? 0);
      expect(bottomOf(terminal)).toBeLessThanOrEqual(height + 1);
      expect(terminal?.height).toBeGreaterThan(100);
    }

    // The terminal takes the focus once, shortly after the panel is opened.
    await expect(page.locator('.xterm textarea')).toBeFocused();
    // A key that is held down presses once.
    await apply.focus();
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    expect(await startedPrograms(page)).toEqual(['codex', 'applied']);
    await expect(card.getByRole('status')).toBeFocused();
  });
}

/** Reads the contrast between the text or icon and the fill behind it. */
async function contrast(element: Locator) {
  return element.evaluate((button) => {
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('The browser gave no canvas.');
    const fills: string[] = [];
    for (let at: Element | null = button; at; at = at.parentElement)
      fills.unshift(getComputedStyle(at).backgroundColor);
    const luminance = () => {
      const [red, green, blue] = Array.from(
        canvas.getImageData(0, 0, 1, 1).data,
        (value) => {
          const part = value / 255;
          return part <= 0.04045
            ? part / 12.92
            : ((part + 0.055) / 1.055) ** 2.4;
        },
      );
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const paint = (colour: string) => {
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
    };
    fills.forEach(paint);
    const behind = luminance();
    paint(getComputedStyle(button).color);
    const symbol = luminance();
    return (
      (Math.max(behind, symbol) + 0.05) / (Math.min(behind, symbol) + 0.05)
    );
  });
}

test('bright terminal colours stay legible in light AI Tools', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light');
  await expect(page.locator('.xterm')).toBeVisible();
  await tell(page, 'data', {
    sessionId: 'codex1',
    data: '\x1b[97mWhite\x1b[93mYellow\x1b[0m',
  });
  const output = page.locator('.xterm-rows');
  await expect(output).toContainText('WhiteYellow');
  for (const word of ['White', 'Yellow']) {
    const ink = output.locator('span').filter({ hasText: word }).first();
    await expect(ink).toBeVisible();
    // The terminal corrects its colours a moment after it writes the text.
    await expect.poll(() => contrast(ink)).toBeGreaterThanOrEqual(4.5);
  }
});

for (const panel of ['TerminalPanel', 'CodingAgentsPanel']) {
  for (const mode of ['light', 'dark']) {
    test(`the Hide symbol of ${panel} stays readable under the pointer in ${mode}`, async ({
      page,
    }) => {
      await openPanel(page, panel, mode);
      const hide = page.getByRole('button', { name: 'Hide' });
      await expect(hide).toBeVisible();
      expect(await contrast(hide)).toBeGreaterThan(4.5);

      await hide.hover();

      // The fill changes over a short transition, so the settled value counts.
      await expect
        .poll(() =>
          hide.evaluate(
            (button) =>
              button.matches(':hover') && button.getAnimations().length === 0,
          ),
        )
        .toBe(true);
      expect(await contrast(hide)).toBeGreaterThan(4.5);
    });
  }

  for (const touch of [false, true]) {
    test.describe(touch ? 'with touch' : 'with a mouse', () => {
      test.use({ hasTouch: touch, isMobile: touch });

      test(`the Hide button of ${panel} stays inside its strip`, async ({
        page,
      }) => {
        await openPanel(page, panel, 'light');
        const hide = page.getByRole('button', { name: 'Hide' });
        await expect(hide).toBeVisible();
        const bounds = await hide.evaluate((button) => {
          const strip = button.parentElement?.parentElement;
          if (!strip) throw new Error('The button has no strip.');
          const inner = button.getBoundingClientRect();
          const outer = strip.getBoundingClientRect();
          return {
            coarse: matchMedia('(pointer: coarse)').matches,
            above: Math.max(0, outer.top - inner.top),
            below: Math.max(0, inner.bottom - outer.bottom),
            large: inner.width >= 24 && inner.height >= 24,
          };
        });

        expect(bounds).toEqual({
          coarse: touch,
          above: 0,
          below: 0,
          large: true,
        });
      });
    });
  }
}
test('AI Tools covers a narrow slide without replacing the running terminal', async ({
  page,
}) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', { inShell: true });
  await page.getByRole('textbox', { name: 'Slide' }).fill('A lesson');
  await toggle(page);
  const program = page.locator('.xterm textarea');
  await expect(program).toBeFocused();
  await tell(page, 'data', { sessionId: 'codex1', data: 'In progress' });
  const output = page.locator('.xterm-rows');
  await expect(output).toContainText('In progress');
  const terminal = await program.elementHandle();
  await page.setViewportSize({ width: 800, height: 640 });
  const panel = page.getByRole('dialog', { name: 'AI Tools' });
  await expect(panel).toBeVisible();
  const workspace = page.locator('[data-panel]').first();
  await expect(workspace).toHaveJSProperty('inert', true);
  expect(await panel.boundingBox()).toEqual(
    await page.locator('[data-panel-group]').boundingBox(),
  );
  await page.keyboard.press('Escape');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Hide' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(panel).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Slide' })).toBeVisible();
  await expect(workspace).toHaveJSProperty('inert', false);
  await expect(output).toContainText('In progress');
  expect(
    await program.evaluate(
      (element, previous) => element === previous,
      terminal,
    ),
  ).toBe(true);
  expect(await startedPrograms(page)).toEqual(['codex']);
  await page.setViewportSize({ width: 480, height: 640 });
  await panel.getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByRole('textbox', { name: 'Slide' })).toBeFocused();
});

test('narrowing the editor moves typing into the sheet', async ({ page }) => {
  await openPanel(page, 'CodingAgentsPanel', 'light', { inShell: true });
  await toggle(page);
  const terminal = page.locator('.xterm textarea');
  await expect(terminal).toBeFocused();
  await page.getByRole('textbox', { name: 'Slide' }).fill('Open harbor');
  await page.setViewportSize({ width: 800, height: 640 });
  await expect(page.getByRole('dialog', { name: 'AI Tools' })).toBeVisible();
  await expect(terminal).toBeFocused({ timeout: 2000 });
});

for (const mode of ['light', 'dark']) {
  test(`AI Tools keeps the session and actions apart in ${mode}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 512, height: 400 });
    await openPanel(page, 'CodingAgentsPanel', mode);
    await expect(
      page.getByRole('button', { name: 'End', exact: true }),
    ).toBeVisible();
    const panel = page.locator('#panel');
    const checkStrip = async () => {
      // The side panel starts at thirty percent and can shrink to eighteen percent.
      for (const width of [154, 90]) {
        await panel.evaluate((element, width) => {
          element.style.width = `${width}px`;
        }, width);
        const fits = await panel.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const items = Array.from(
            element.querySelectorAll('h2,h3,button'),
          ).map((item) => item.getBoundingClientRect());
          return items.every(
            (item, i) =>
              item.left >= box.left &&
              item.right <= box.right &&
              items
                .slice(0, i)
                .every(
                  (other) =>
                    other.right <= item.left ||
                    item.right <= other.left ||
                    other.bottom <= item.top ||
                    item.bottom <= other.top,
                ),
          );
        });
        expect.soft(fits, `Strip at ${width}px`).toBe(true);
        const intro = page.getByRole('region', { name: 'Assistant' });
        const canRead = await intro.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
          return (
            element.scrollTop + element.clientHeight >= element.scrollHeight - 1
          );
        });
        expect.soft(canRead, `Introduction at ${width}px`).toBe(true);
      }
    };
    await checkStrip();
    await tell(page, 'exit', { sessionId: 'codex1', code: 0 });
    await expect(
      page.getByRole('button', { name: 'Start again' }),
    ).toBeVisible();
    await checkStrip();
  });
}

test('the terminal has a heading and a named hide button', async ({ page }) => {
  await openPanel(page, 'TerminalPanel', 'dark');
  await expect(page.getByRole('heading', { name: 'Terminal' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Hide terminal' }),
  ).toBeVisible();
});
