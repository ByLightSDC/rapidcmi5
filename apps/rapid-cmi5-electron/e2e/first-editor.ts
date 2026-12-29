import type { ElectronApplication, Page } from '@playwright/test';
import { rendererAppPort } from '../src/app/constants';

export const rendererURL = new URL(
  process.env.RENDERER_URL ?? `http://localhost:${rendererAppPort}`,
).href;

/** The first window can still show its empty document when Playwright finds it. */
export async function firstEditor(
  app: ElectronApplication,
  observe?: (page: Page) => void,
) {
  const page = await app.firstWindow();
  observe?.(page);
  await page.waitForURL(rendererURL, { waitUntil: 'domcontentloaded' });
  return page;
}
