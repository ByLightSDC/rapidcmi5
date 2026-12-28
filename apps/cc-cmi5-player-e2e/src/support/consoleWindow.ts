import { expect, type Locator, type Page } from '@playwright/test';

/** The button in the lab block that opens the console of a machine. */
export function consoleButton(page: Page, machine: string) {
  const button = page.getByTestId('scenario-console-button');
  // The innermost element that holds both the name and a button is the row.
  return page
    .locator('div')
    .filter({ has: page.getByText(machine, { exact: true }) })
    .filter({ has: button })
    .last()
    .getByTestId('scenario-console-button');
}

/** The console window of a machine. In a tab of its own a console has no name. */
export function consoleWindow(page: Page, machine?: string) {
  return page
    .getByTestId('scenario-console-popup')
    .filter({ hasText: machine });
}

export async function expectConnected(window: Locator) {
  await expect(window).toHaveAttribute('data-connected', 'true');
}

/** Opens the console of a machine and waits until it is connected. */
export async function openConsole(page: Page, machine: string) {
  await consoleButton(page, machine).click();
  const window = consoleWindow(page, machine);
  await expectConnected(window);
  return window;
}

/** Drags a window down by its title, away from the buttons of the lab block. */
export async function moveAside(window: Locator) {
  const { mouse } = window.page();
  await window.locator('#draggable-dialog-title').hover();
  await mouse.down();
  await mouse.move(720, 900, { steps: 5 });
  await mouse.up();
}

export async function clickPicture(window: Locator) {
  await window.locator('[id^="display-"]').click();
}

/** Clicks into the picture, which gives it the keyboard, and presses a key. */
export async function pressKey(window: Locator, key: string) {
  await clickPicture(window);
  await window.page().keyboard.press(key);
}

/** The shade in the middle of the picture, which differs for each connection. */
export function pictureShade(window: Locator) {
  return window.locator('canvas').evaluateAll((canvases) => {
    const shades = canvases.map((canvas) => {
      if (!(canvas instanceof HTMLCanvasElement)) return 0;
      const drawing = canvas.getContext('2d');
      const { width, height } = canvas;
      if (!drawing || !width || !height) return 0;
      return drawing.getImageData(width / 2, height / 2, 1, 1).data[0];
    });
    return Math.max(...shades);
  });
}
