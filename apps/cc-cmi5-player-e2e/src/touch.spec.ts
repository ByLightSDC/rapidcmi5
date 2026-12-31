import { activityText } from './support/activities';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import {
  consoleButton,
  consoleWindow,
  expectConnected,
} from './support/consoleWindow';

const tap = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first().tap();

async function expectTouchTargets(page: Page) {
  const undersized = await page
    .locator('button, [role="button"], [role="tab"], nav a, .MuiInputBase-root')
    .evaluateAll((elements) =>
      elements
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.height > 0 &&
            !element.closest('[inert],[aria-hidden="true"]') &&
            getComputedStyle(element).visibility !== 'hidden' &&
            (Number(box.width.toFixed(3)) < 44 ||
              Number(box.height.toFixed(3)) < 44)
          );
        })
        .map(
          (element) =>
            element.getAttribute('aria-label') ||
            element.textContent ||
            element.className,
        ),
    );
  expect.soft(undersized).toEqual([]);
  const excess = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  expect.soft(excess).toBe(0);
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the heading links, outline, settings and exit actions have room for a finger', async ({
    page,
    openLesson,
  }) => {
    await openLesson({
      labs: [],
      isSetUp: false,
      text: '## More\n\nRead on.\n\n## Next\n\nDo this.',
    });
    await tap(page, 'On this page');
    await expect(
      page.getByRole('dialog', { name: 'On this page' }),
    ).toBeVisible();
    await expectTouchTargets(page);
    await tap(page, 'Close On this page');
    await tap(page, 'Reading settings');
    await expect(
      page.getByRole('dialog', { name: 'Reading settings' }),
    ).toBeVisible();
    await expectTouchTargets(page);
    await tap(page, 'Close');
    await tap(page, 'Course navigation');
    await expect(page.getByTestId('player-slide-tab-0')).toBeVisible();
    await expectTouchTargets(page);
    await tap(page, 'Lesson summary');
    await expect(page.getByTestId('player-exit-slide')).toBeVisible();
    await expectTouchTargets(page);
  });

  test('tabs, callouts, answers and activity buttons have room for a finger', async ({
    page,
    openLesson,
  }) => {
    const tabs = `::::tabs
:::tabContent{title="A"}
One.
:::

:::tabContent{title="B"}
Two.
:::
::::`;
    await openLesson({
      labs: [],
      isSetUp: false,
      text: [tabs, ':::tip{title="Tip"}\nA tip.\n:::', activityText].join(
        '\n\n',
      ),
    });
    await expect(
      page.getByRole('tab', { name: 'A', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check answer' }),
    ).toBeVisible();
    await expect(page.getByTestId('code-editor-frame')).toBeVisible();
    await expectTouchTargets(page);
  });

  test('a finger can open the console options and return to the lesson', async ({
    page,
    openLesson,
    consoles,
  }) => {
    await openLesson();
    const trigger = consoleButton(page, 'Workstation');
    await expect(trigger).toBeVisible();
    await expectTouchTargets(page);
    await trigger.tap();
    const win = consoleWindow(page, 'Workstation');
    await expectConnected(win);
    await tap(page, 'Console options');
    await expect(
      win.getByRole('group', { name: 'Console options' }),
    ).toBeVisible();
    await expectTouchTargets(page);
    await tap(page, 'Console options');
    await tap(page, 'Back to the lesson');
    await expect(trigger).toBeVisible();
    await trigger.tap();
    await expectConnected(win);
    expect(consoles.connections).toHaveLength(1);
  });

  test('the console can be floated and docked again by touch', async ({
    page,
    openLesson,
    consoles,
  }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await openLesson();
    await consoleButton(page, 'Workstation').tap();
    const win = consoleWindow(page, 'Workstation');
    await expectConnected(win);
    await tap(page, 'Float console');
    await expectTouchTargets(page);
    await tap(page, 'Dock console');
    await expectConnected(win);
    expect(consoles.connections).toHaveLength(1);
  });
});
