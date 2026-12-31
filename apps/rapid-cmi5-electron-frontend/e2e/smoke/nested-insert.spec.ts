import { chooseMoreTool } from '../screens';
import { openCourse, richText } from './support/slides';
import { expect, test } from './support/test';

const containers = [
  ['tab', '::::tabs\n:::tabContent{title="Read"}', ':::\n::::'],
  ['column', '::::gridContainer\n:::grid', ':::\n::::'],
  ['section', '::::accordion\n:::accordionContent{title="Read"}', ':::\n::::'],
  ['step', '::::steps\n:::stepContent{title="Read"}', ':::\n::::'],
  ['callout', ':::tip{title="Read" collapse="open"}', ':::'],
];

function unavailable(field: string, name: string) {
  return (
    name === 'Divider' ||
    (field === 'tab' &&
      ['Columns', 'Accordion', 'Layout Box'].includes(name)) ||
    (field === 'column' && name === 'Columns') ||
    (field === 'callout' && name === 'Accordion')
  );
}

for (const [field, start, end] of containers) {
  test(`inserting a layout in a ${field} keeps it between the same lines`, async ({
    page,
  }) => {
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const slide = richText(page);
    await openCourse(page, ['Ready']);
    await chooseMoreTool(page, 'Edit Markdown');
    await page
      .locator('.cm-content')
      .first()
      .fill(
        'Above\n\n' + start + '\nFirst line\n\nLast line\n' + end + '\n\nBelow',
      );
    await button('Back to editor').click();
    const first = slide.getByText('First line', { exact: true });
    const content = first.locator(
      'xpath=ancestor::*[@contenteditable="true"][1]',
    );
    const blocks = content.locator(':scope > [data-lexical-decorator]');
    await first.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    for (const [name, layout] of [
      ['Statement', 'Left Aligned'],
      ['Attributed quote', 'Horizontal'],
      ['Tabs'],
      ['Guided steps'],
      ['Accordion'],
      ['Columns'],
      ['Layout Box'],
      ['Divider'],
      ['Note'],
    ]) {
      await test.step(name, async () => {
        const slash = name === 'Statement' || name === 'Tabs';
        if (slash) await page.keyboard.press('/');
        else await button('Insert').click();
        const option = (label: string) =>
          page.getByRole('option', { name: label, exact: true });
        if (name === 'Note') await option('Callouts').click();
        if (unavailable(field, name)) {
          await expect(option(name)).toBeDisabled();
          await expect(option(name)).toContainText('Choose a line outside');
          await page.keyboard.press('Escape');
          await content.locator(':scope > p').nth(1).click();
          return;
        }
        await option(name).click();
        if (layout) {
          await button(layout).click();
          await button('Apply').click();
        }
        await expect(blocks).toHaveCount(1);
        await expect(content.locator(':scope > :first-child')).toHaveText(
          'First line',
        );
        await expect(content.locator(':scope > :last-child')).toHaveText(
          'Last line',
        );
        await expect(slide.locator(':scope > :last-child')).toHaveText('Below');
        await button('Undo').click();
        await expect(blocks).toHaveCount(0);
        await expect(content.locator(':scope > p')).toHaveText([
          'First line',
          '',
          'Last line',
        ]);
        await content.locator(':scope > p').nth(1).click();
      });
    }
  });
}
