import { selectSlide } from '../support/slides';
import { test, expect } from '../fixtures/moodle-course-fixture';

test.describe('test basic components @content', () => {
  test.use({ auName: 'Components:Basic' });
  test.beforeEach(async ({ player }) => {
    await selectSlide(player);
  });

  test('renders a tabs directive', async ({ player }) => {
    await expect(
      player.getByTestId('player-slide-content').getByTestId('directive-tabs'),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('renders an accordion directive', async ({ player }) => {
    await expect(
      player
        .getByTestId('player-slide-content')
        .getByTestId('directive-accordion'),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('shows the fixture tab labels', async ({ player }) => {
    const slideContent = player.getByTestId('player-slide-content');
    await expect(slideContent.getByText('Tab 1 Title')).toBeVisible();
    await expect(slideContent.getByText('Tab 2 Title')).toBeVisible();
    await expect(slideContent.getByText('Tab 3 Title')).toBeVisible();
  });

  test('shows the fixture accordion section labels', async ({ player }) => {
    const slideContent = player.getByTestId('player-slide-content');
    await expect(slideContent.getByText('Accordion 1 Title')).toBeVisible();
    await expect(slideContent.getByText('Accordion 2 Title')).toBeVisible();
    await expect(slideContent.getByText('Accordion 3 Title')).toBeVisible();
  });

  test('renders a statements directive', async ({ player }) => {
    await expect(
      player
        .getByTestId('player-slide-content')
        .getByTestId('directive-statements'),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('shows the fixture statement text', async ({ player }) => {
    await expect(
      player
        .getByTestId('player-slide-content')
        .getByText('Statement: e2e fixture statement content'),
    ).toBeVisible();
  });

  test('renders a grid (layout grid) directive', async ({ player }) => {
    await expect(
      player.getByTestId('player-slide-content').getByTestId('directive-grid'),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('shows both grid cell labels', async ({ player }) => {
    const slideContent = player.getByTestId('player-slide-content');
    await expect(slideContent.getByText('Cell 1: Cell A')).toBeVisible();
    await expect(slideContent.getByText('Cell 2: Cell B')).toBeVisible();
  });

  test('renders the Quote admonition with its content', async ({ player }) => {
    // The fixture quote is a `:::quote` admonition with collapse — its body is
    // hidden by default, so the text is in the DOM but not visible. Assert it
    // rendered (attached) rather than visible. (To assert visibility we'd need
    // to expand the admonition first by clicking its title toggle.)
    await expect(
      player
        .getByTestId('player-slide-content')
        .getByText('Quote: e2e fixture quote content'),
    ).toBeAttached({ timeout: 10_000 });
  });

  test('renders a <table>', async ({ player }) => {
    const table = player
      .getByTestId('player-slide-content')
      .locator('table')
      .first();
    await expect(table).toBeVisible({ timeout: 10_000 });
  });
});
