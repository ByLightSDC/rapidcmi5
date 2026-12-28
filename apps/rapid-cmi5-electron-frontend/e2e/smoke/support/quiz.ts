import { expect, Locator, Page } from '@playwright/test';
import { createFirstCourse, openProject } from './project';
import { richText, slidePath, writeFiles } from './slides';

/** The editor writes the JSON of a block with this indent. */
export const block = (name: string, content: object) =>
  `:::${name}{#q1 data-note="keep"}\n\`\`\`json\n${JSON.stringify(content, null, 1)}\n\`\`\`\n:::`;

/** Opens a slide with the block between two paragraphs. */
export async function openBlock(page: Page, text: string) {
  await createFirstCourse(page);
  await writeFiles(page, { [slidePath(1)]: `Intro\n\n${text}\n\nOutro\n` });
  await openProject(page);
  await expect(richText(page)).toContainText('Outro');
}

/** The content of the block in the slide, before any save to the project. */
export const stored = (page: Page) =>
  richText(page).evaluate((element) => {
    const { _nodeMap: nodes } = Reflect.get(
      element,
      '__lexicalEditor',
    ).getEditorState();
    for (const node of nodes.values()) {
      if (node.__type === 'directive') {
        return JSON.parse(node.__mdastNode.children[0].value);
      }
    }
  });

export const field = (page: Page, name: string) =>
  page.getByTestId(`field-${name}`).first();

/** Opens the settings, which are closed until one of them has an error. */
export async function openSettings(within: Page | Locator) {
  const toggle = within.getByRole('button', { name: /^(Quiz|CTF) settings$/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
