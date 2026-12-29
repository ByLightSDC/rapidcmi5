import { expect, type FrameLocator } from '@playwright/test';

export function outline(player: FrameLocator) {
  return player.getByRole('navigation', { name: 'Slides' });
}
export function slides(player: FrameLocator) {
  return outline(player).getByRole('list').getByRole('button');
}

export async function showSlides(player: FrameLocator) {
  const toggle = player.getByRole('button', {
    name: /^(Course navigation|Hide navigation)$/,
  });
  await expect(toggle).toBeVisible({ timeout: 30000 });
  if ((await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
  await expect(outline(player)).toBeVisible();
}

export async function selectSlide(player: FrameLocator, index = 0) {
  await showSlides(player);
  const row = slides(player).nth(index);
  await row.click();
  await expect(row).toHaveAttribute('aria-current', 'page');
}
