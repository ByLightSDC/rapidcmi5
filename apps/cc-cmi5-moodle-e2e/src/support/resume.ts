import { expect, type FrameLocator, type Page } from '@playwright/test';

// Read the state that the LMS sends to the new launch. A write from the old page can still be pending.
export async function resume(
  page: Page,
  relaunch: () => Promise<FrameLocator>,
) {
  const [response, player] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === 'GET' &&
        Boolean(
          new URL(r.url()).searchParams
            .get('stateId')
            ?.endsWith('/states/courseAUProgress'),
        ),
      { timeout: 30000 },
    ),
    relaunch(),
  ]);
  if (response.status() === 404) return { player, progress: undefined };
  expect(response.ok()).toBe(true);
  const { progress } = await response.json();
  expect(progress).toHaveProperty('auProgress', expect.any(Number));
  return { player, progress };
}
