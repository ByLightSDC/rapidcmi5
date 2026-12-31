import { test, expect } from '../fixtures/moodle-course-fixture';
import { outline, showSlides, slides } from '../support/slides';
import { resume } from '../support/resume';
import type { FrameLocator } from '@playwright/test';

function bar(player: FrameLocator) {
  return player.getByRole('progressbar', { name: 'Lesson progress' });
}

test.describe('quiz progress @chrome', () => {
  // This slide cannot earn credit while the test waits for the page to load.
  test.use({ auName: 'Quiz:Basic' });
  test('a relaunched quiz shows the progress returned by the LMS', async ({
    player,
    page,
    relaunch,
  }) => {
    await showSlides(player);
    const resumed = await resume(page, relaunch);
    await showSlides(resumed.player);
    const percent = Math.round(resumed.progress?.auProgress ?? 0);
    await expect(bar(resumed.player)).toHaveAttribute(
      'aria-valuenow',
      String(percent),
    );
    await expect(
      resumed.player.getByTestId('player-progress-label'),
    ).toHaveText(`${percent}%`);
  });
});

test.describe('player progress bar @chrome', () => {
  test.use({ auName: 'Components:Basic' });
  test.beforeEach(async ({ player }) => {
    await showSlides(player);
  });

  test('renders with an accessible determinate bar', async ({ player }) => {
    await expect(bar(player)).toBeVisible();
    await expect(bar(player)).toHaveAttribute('aria-valuenow', /^\d+$/);
  });

  test('label and bar value stay in sync', async ({ player }) => {
    await expect(async () => {
      const value = await bar(player).getAttribute('aria-valuenow');
      expect(value).toMatch(/^\d+$/);
      await expect(player.getByTestId('player-progress-label')).toHaveText(
        `${value}%`,
      );
    }).toPass({ timeout: 10000 });
  });

  test('reaches 100% after viewing every content slide', async ({ player }) => {
    await player.getByRole('button', { name: 'Hide navigation' }).click();
    await expect(outline(player)).toBeHidden();
    await showSlides(player);
    const rows = slides(player);
    const total = await rows.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) {
      await rows.nth(i).click();
      await expect(player.getByRole('main')).toBeVisible();
      await player.getByTestId('slide-end-sentinel').scrollIntoViewIfNeeded();
      const atLeast = Math.floor(((i + 1) / total) * 100);
      await expect
        .poll(
          async () =>
            Number(
              await player
                .getByTestId('player-progress-bar')
                .getAttribute('data-progress'),
            ),
          { timeout: 15000 },
        )
        .toBeGreaterThanOrEqual(atLeast);
    }
    await outline(player)
      .getByRole('button', { name: 'Exit lesson', exact: true })
      .click();
    await expect(
      player.getByRole('heading', { name: 'Lesson summary' }),
    ).toBeVisible();
    await expect(
      player
        .getByTestId('player-exit-slide')
        .getByRole('button', { name: 'Exit lesson' }),
    ).toBeVisible();
    await expect(
      player.getByText('Your completion and scores are saved.', {
        exact: false,
      }),
    ).toBeVisible({ timeout: 30000 });
    await expect(bar(player)).toHaveAttribute('aria-valuenow', '100', {
      timeout: 30000,
    });
  });

  test('launches without console errors or uncaught exceptions', async ({
    player,
    playerErrors,
  }) => {
    await expect(player.getByRole('main')).toBeVisible({ timeout: 20000 });
    playerErrors.assertClean();
  });
});
