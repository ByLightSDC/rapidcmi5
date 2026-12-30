import { slideNavigation } from '../../screens';
import { expect, Locator, Page } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
  saveFiles,
} from './project';

export const table = (cell: string) =>
  `Bays\n\n| Bay |\n| --- |\n| ${cell} |\n\nEnd`;
export const slidePath = (number: number) =>
  `first/introduction/slide-${number}.md`;
/** The first slide of the second lesson, whose title is Other. */
export const otherSlidePath = 'first/second/other.md';

export const saveButton = (page: Page) =>
  page.getByRole('button', { name: 'Save Files', exact: true });
export const richText = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' }).first();

/**
 * Writes the course as an earlier session left it, and opens the project. The
 * first lesson has the given slides, and another text adds a second lesson.
 */
export async function openCourse(
  page: Page,
  texts: string[],
  otherText?: string,
) {
  await createFirstCourse(page);
  const course = await readProjectFile(page, 'first/RC5.yaml');
  const entry = (number: number) =>
    `          - slideTitle: Slide ${number}\n            filepath: ${slidePath(number)}\n`;
  const [start, end] = (course ?? '').split(entry(1));
  if (end === undefined) throw new Error('The first slide is not listed.');
  const files = Object.fromEntries(
    texts.map((text, index) => [slidePath(index + 1), text]),
  );
  const entries = texts.map((_text, index) => entry(index + 1)).join('');
  // A lesson starts with a dash at this indent and ends where that is left.
  const lessonStart = start.lastIndexOf('\n      - ') + 1;
  const lessonEnd = end.search(/^ {0,6}\S/m);
  const rest = lessonEnd < 0 ? '' : end.slice(lessonEnd);
  const lessonTail = lessonEnd < 0 ? end : end.slice(0, lessonEnd);
  let lessons = start + entries + lessonTail;
  if (otherText !== undefined) {
    files[otherSlidePath] = otherText;
    lessons += (start.slice(lessonStart) + entry(1) + lessonTail)
      .replaceAll('Introduction', 'Second')
      .replaceAll('introduction', 'second')
      .replaceAll('Slide 1', 'Other')
      .replaceAll('slide-1', 'other');
  }
  await writeFiles(page, { 'first/RC5.yaml': lessons + rest, ...files });
  await openProject(page);
  await expect(richText(page)).toHaveText(texts[0]);
  await expect(saveButton(page)).toBeDisabled();
}

/** Writes files of the project past the app. */
export async function writeFiles(page: Page, files: Record<string, string>) {
  await page.evaluate(async (files) => {
    const root = await navigator.storage.getDirectory();
    for (const [path, text] of Object.entries(files)) {
      const names = ['local-project', ...path.split('/')];
      const name = names.pop() ?? '';
      let folder = root;
      for (const part of names) {
        folder = await folder.getDirectoryHandle(part, { create: true });
      }
      const file = await folder.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(text);
      await writer.close();
    }
  }, files);
}

export async function openSlide(page: Page, number: number, count = 3) {
  await page
    .getByTestId('course-tree')
    .getByText(`Slide ${number}`, { exact: true })
    .click();
  await expect(slideNavigation(page, number, count)).toBeVisible();
}

export async function typeAfter(page: Page, text: string, typed: string) {
  await richText(page).getByText(text, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(typed);
  await expect(richText(page)).toContainText(text + typed);
}

/**
 * Puts the caret at the end of its line in a rich text field. Enter and
 * Backspace act where the editor holds the caret, which follows the caret of
 * the page a moment later, so this waits for the one of the editor.
 */
export async function moveToEnd(field: Locator) {
  await expect
    .poll(async () => {
      await field.press('End');
      return field.evaluate((element) => {
        const state = Reflect.get(element, '__lexicalEditor').getEditorState();
        return state.read(() => {
          const caret = state._selection?.focus;
          return caret && caret.offset === caret.getNode().getTextContentSize();
        });
      });
    })
    .toBe(true);
}

/** Pastes a second line into a field that holds one paragraph and ignores Enter. */
export async function pasteSecondLine(field: Locator, text: string) {
  await field.evaluate((element, line) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', `\n${line}`);
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
  await expect(field).toContainText(text);
}

/**
 * Makes the writer of the editor fail from now on for every table, or only for
 * those on a slide that contains the given text.
 */
export async function breakTableWriter(page: Page, text = '') {
  // The editor also throws this error itself, and the development server would
  // cover the page with it.
  await page.addStyleTag({
    content: '#webpack-dev-server-client-overlay { display: none; }',
  });
  await richText(page).evaluate((element, text) => {
    const { _nodes: nodes } = Reflect.get(element, '__lexicalEditor');
    const table = nodes.get('table').klass.prototype;
    const write = table.getMdastNode;
    table.getMdastNode = function () {
      const slide = this.getTopLevelElement().getParent();
      if (slide.getTextContent().includes(text)) {
        throw new Error('The table cannot be written');
      }
      return write.call(this);
    };
  }, text);
}

/** Saves and gives the message of the save. */
export async function save(page: Page) {
  const message = page.getByRole('alert').filter({ hasText: 'Files Saved' });
  // A save does not show its message anew while that of an earlier one is
  // still there, and that one can go before it is seen here.
  await expect(message).toBeHidden();
  const dialog = await saveFiles(page);
  // The message goes after some seconds, on a slow machine before the dialog is
  // seen to be closed.
  await Promise.all([
    expect(message).toBeVisible(),
    expect(dialog).toBeHidden(),
  ]);
  return message;
}

export const readSlides = async (page: Page) => [
  await readProjectFile(page, slidePath(1)),
  await readProjectFile(page, slidePath(2)),
  await readProjectFile(page, slidePath(3)),
];
