import { selectSlide } from '../support/slides';
import { test, expect } from '../fixtures/moodle-course-fixture';

// Only the slide should count. The course logo is also an image.
test.describe('test basic media @content', () => {
  test.use({ auName: 'Media:Basic' });

  test('Image slide renders an <img>', async ({ player }) => {
    await selectSlide(player, 0);

    const slideImage = player
      .getByTestId('player-slide-content')
      .locator('img')
      .first();
    await expect(slideImage).toBeVisible({ timeout: 10_000 });
  });

  test('Video slide renders a <video>', async ({ player }) => {
    await selectSlide(player, 1);

    const video = player
      .getByTestId('player-slide-content')
      .locator('video')
      .first();
    // <video> can report zero-size until metadata loads — toBeAttached is the
    // honest assertion: the element exists in the DOM.
    await expect(video).toBeAttached({ timeout: 10_000 });
  });

  test('Audio slide renders an <audio>', async ({ player }) => {
    await selectSlide(player, 2);

    const audio = player
      .getByTestId('player-slide-content')
      .locator('audio')
      .first();
    await expect(audio).toBeAttached({ timeout: 10_000 });
  });
});
