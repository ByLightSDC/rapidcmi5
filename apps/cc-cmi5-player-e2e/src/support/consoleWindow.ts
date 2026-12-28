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

/** The window that shows the console of a machine. */
export function consoleWindow(page: Page, machine: string) {
  return page.getByRole('region', { name: `${machine} console` });
}

/** The picture that a window or a page shows. The other open ones are hidden. */
export function picture(place: Locator) {
  return place.locator('[id^="display-"]').filter({ visible: true });
}

export async function expectConnected(place: Locator) {
  await expect(
    place.getByTestId('scenario-console-popup').filter({ visible: true }),
  ).toHaveAttribute('data-connected', 'true');
}

/** Opens the console of a machine and waits until it is connected. */
export async function openConsole(page: Page, machine: string) {
  await consoleButton(page, machine).click();
  const window = consoleWindow(page, machine);
  await expectConnected(window);
  return window;
}

/** Presses a button in the header of a window. */
export async function press(window: Locator, name: string) {
  await window.getByRole('button', { name, exact: true }).click();
}

/** Clicks into the picture, which gives it the keyboard, and presses a key. */
export async function pressKey(place: Locator, key: string) {
  await picture(place).click();
  await place.page().keyboard.press(key);
}

/** The shade in the middle of the picture, which differs for each connection. */
export function pictureShade(window: Locator) {
  return picture(window)
    .locator('canvas')
    .evaluateAll((canvases) => {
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
