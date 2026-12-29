import { workspaceRoot } from '@nx/devkit';
import { expect, Page, test } from './support/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';

// The panels open only in the desktop app, so the real components are loaded
// here inside the shell's theme, on a page that does not load the editor.
const outsideEditor = '/assets/plugins.json';

async function openPanel(
  page: Page,
  panel: string,
  mode: string,
  { props = '', started = {} }: { props?: string; started?: object } = {},
) {
  await page.goto(outsideEditor);
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { ProductThemeProvider } from '../../../../packages/ui/src/lib/styles/theme/ProductThemeProvider';
        import Panel from '../../src/app/components/terminal/${panel}';
        const listen = () => () => undefined;
        window.startedPrograms = [];
        const sessionOf = (program) => ({
          start: async () => {
            window.startedPrograms.push(program);
            return { sessionId: program, ...${JSON.stringify(started)} };
          },
          input: async () => undefined,
          resize: async () => undefined,
          stop: async () => undefined,
          onData: listen,
          onExit: listen,
          onError: listen,
        });
        Object.assign(window, {
          terminalApi: sessionOf('terminal'),
          claudeApi: sessionOf('claude'),
          codexApi: sessionOf('codex'),
        });
        document.body.innerHTML = '<div id="panel" style="height: 300px"></div>';
        createRoot(document.getElementById('panel')).render(
          <ProductThemeProvider preference="${mode}">
            <Panel open showFloatingButton={false} ${props} />
          </ProductThemeProvider>,
        );
      `,
      loader: 'tsx',
      resolveDir: __dirname,
    },
    bundle: true,
    // The panel uses one function of the shared library, whose whole index needs
    // more than this small bundle can load.
    alias: {
      '@rapid-cmi5/ui': resolve(
        workspaceRoot,
        'packages/ui/src/lib/cmi5/mdx/plugins/diff-source/changedLines.ts',
      ),
    },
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

/** What openPanel recorded. The page is typed without the list, which only this spec adds to it. */
const startedPrograms = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { startedPrograms: string[] }).startedPrograms,
  );

for (const used of [null, 'claude', 'codex']) {
  test(`AI Tools opens Codex alone when ${used ?? 'nothing'} was used last`, async ({
    page,
  }) => {
    await page.goto(outsideEditor);
    await page.evaluate((mode) => {
      if (mode) localStorage.setItem('codingAgents.mode', mode);
    }, used);

    await openPanel(page, 'CodingAgentsPanel', 'light');

    await expect.poll(() => startedPrograms(page)).toEqual(['codex']);
    await expect(page.getByRole('button')).toHaveText(['Codex', '']);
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
  await expect(alert).toHaveText(problem);
  // The terminal keeps the rest of the panel, below the sentence.
  const [above, terminal] = await Promise.all(
    [alert, page.locator('.xterm')].map((part) => part.boundingBox()),
  );
  expect(terminal?.y).toBeGreaterThanOrEqual(
    (above?.y ?? 0) + (above?.height ?? 0),
  );
  expect(terminal?.height).toBeGreaterThan(100);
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

/** Reads the contrast between the symbol of a button and the fill behind it. */
async function symbolContrast(page: Page) {
  return page.getByRole('button', { name: 'Hide' }).evaluate((button) => {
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

for (const panel of ['TerminalPanel', 'CodingAgentsPanel']) {
  for (const mode of ['light', 'dark']) {
    test(`the Hide symbol of ${panel} stays readable under the pointer in ${mode}`, async ({
      page,
    }) => {
      await openPanel(page, panel, mode);
      const hide = page.getByRole('button', { name: 'Hide' });
      await expect(hide).toBeVisible();
      expect(await symbolContrast(page)).toBeGreaterThan(4.5);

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
      expect(await symbolContrast(page)).toBeGreaterThan(4.5);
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
