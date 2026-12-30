import {
  $createNodeSelection,
  $getSelection,
  $isNodeSelection,
  $setSelection,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
  LexicalEditor,
  SELECTION_CHANGE_COMMAND,
  SKIP_DOM_SELECTION_TAG,
} from 'lexical';

import {
  onSelectionWithoutFocus,
  restoreSelectionOnFocus,
} from './slideFocusPlugin';

let rootEditor: LexicalEditor;
let slide: HTMLElement;
let nestedField: HTMLElement;
let dialog: HTMLElement;
let callback: jest.Mock;

// Lexical scrolls a collapsed caret into view, but jsdom has no layout.
beforeAll(() => {
  Range.prototype.getBoundingClientRect = () =>
    document.body.getBoundingClientRect();
});

beforeEach(() => {
  document.body.innerHTML =
    '<div id="slide" tabindex="0"><p>Text</p><input /></div><div role="dialog"><button></button></div>';
  slide = document.querySelector('#slide') as HTMLElement;
  nestedField = document.querySelector('input') as HTMLElement;
  dialog = document.querySelector('button') as HTMLElement;
  rootEditor = createEditor({
    onError: (error) => {
      throw error;
    },
  });
  rootEditor.setRootElement(slide);
  callback = jest.fn();
  onSelectionWithoutFocus(rootEditor, callback);
  restoreSelectionOnFocus(rootEditor);
});

const changeSelection = () =>
  rootEditor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined);

it('reports a selection that changes after a dialog took the focus back', () => {
  slide.focus();
  dialog.focus();
  changeSelection();
  expect(callback).toHaveBeenCalledTimes(1);
});

it('reports nothing while the slide or a field in it has the focus', () => {
  slide.focus();
  changeSelection();
  nestedField.focus();
  changeSelection();
  expect(callback).not.toHaveBeenCalled();
});

function leaveSelection(anchor: number, focus = anchor) {
  slide.focus();
  rootEditor.update(
    () => {
      const text = $createTextNode('Last line');
      $getRoot().append($createParagraphNode().append(text));
      text.select(anchor, focus);
    },
    { discrete: true },
  );
  const page = document.getSelection();
  const line = page?.anchorNode;
  if (!page || !line) throw new Error('The line has no selection.');
  dialog.focus();
  page.removeAllRanges();
  return { page, line };
}

it.each([
  [4, 4],
  [6, 2],
])(
  'restores the slide selection from %i to %i after a field took it',
  async (anchor, focus) => {
    const { page, line } = leaveSelection(anchor, focus);
    slide.focus();
    await Promise.resolve();
    expect(page.anchorNode).toBe(line);
    expect(page.anchorOffset).toBe(anchor);
    expect(page.focusNode).toBe(line);
    expect(page.focusOffset).toBe(focus);
  },
);

it('takes the browser range even before selectionchange reaches the editor', async () => {
  const { page, line } = leaveSelection(8);
  slide.focus();
  await Promise.resolve();
  page.setBaseAndExtent(line, 7, line, 3);
  dialog.focus();
  page.removeAllRanges();
  slide.focus();
  await Promise.resolve();
  expect([page.anchorOffset, page.focusOffset]).toEqual([7, 3]);
});

it('drops the selection if the dialog closes without returning focus', async () => {
  const { page, line } = leaveSelection(4);
  dialog.parentElement?.remove();
  await Promise.resolve();
  slide.focus();
  await Promise.resolve();
  expect(page.anchorNode === line && page.anchorOffset === 4).toBe(false);
});

it('keeps a backward range across a focus trap and a reimport', async () => {
  const { page } = leaveSelection(6, 2);
  rootEditor.update(
    () => {
      const text = $createTextNode('Last line');
      $getRoot().clear().append($createParagraphNode().append(text));
      text.selectStart();
    },
    { discrete: true, tag: SKIP_DOM_SELECTION_TAG },
  );
  slide.focus();
  dialog.focus();
  await Promise.resolve();
  slide.focus();
  await Promise.resolve();
  expect(page.anchorNode?.textContent).toBe('Last line');
  expect([page.anchorOffset, page.focusOffset]).toEqual([6, 2]);
});

it('leaves a replacement paragraph alone if the original was removed', async () => {
  const { page } = leaveSelection(4);
  rootEditor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append($createTextNode('New paragraph')),
        );
    },
    { discrete: true, tag: SKIP_DOM_SELECTION_TAG },
  );
  slide.focus();
  await Promise.resolve();
  expect(page.anchorOffset).toBe(0);
});

it('keeps the nearest position when a field shortens the line while away', async () => {
  const { page } = leaveSelection(9);
  dialog.addEventListener('input', () => {
    rootEditor.update(
      () => {
        $getRoot().getAllTextNodes()[0].setTextContent('Last');
      },
      { discrete: true, tag: SKIP_DOM_SELECTION_TAG },
    );
  });
  dialog.dispatchEvent(new Event('input'));
  slide.focus();
  await Promise.resolve();
  expect(page.anchorNode?.textContent).toBe('Last');
  expect(page.anchorOffset).toBe(4);
});

it.each([
  [0, 0],
  [1, 5],
  [2, 2],
])(
  'respects a page selection from %i to %i made before focus',
  async (anchor, focus) => {
    dialog.parentElement?.removeAttribute('role');
    const { page, line } = leaveSelection(8);
    page.setBaseAndExtent(line, anchor, line, focus);
    // jsdom collapses the range after focus, unlike the browser.
    slide.dispatchEvent(new FocusEvent('focus'));
    await Promise.resolve();
    expect([page.anchorOffset, page.focusOffset]).toEqual([anchor, focus]);
  },
);

it('forgets the dialog when focus goes elsewhere first', async () => {
  const { page, line } = leaveSelection(4);
  const outside = document.createElement('button');
  document.body.append(outside);
  outside.focus();
  slide.focus();
  await Promise.resolve();
  expect(page.anchorNode === line && page.anchorOffset === 4).toBe(false);
});

it('does not put the old caret into another slide', async () => {
  slide.dataset.slideMark = '1';
  const { page, line } = leaveSelection(4);
  slide.dataset.slideMark = '2';
  slide.focus();
  await Promise.resolve();
  expect(page.anchorNode === line && page.anchorOffset === 4).toBe(false);
});

it('returns through a second dialog to the original slide range', async () => {
  const { page, line } = leaveSelection(4);
  const other = document.createElement('button');
  other.setAttribute('role', 'dialog');
  document.body.append(other);
  other.focus();
  dialog.focus();
  slide.focus();
  await Promise.resolve();
  expect(page.anchorNode).toBe(line);
  expect(page.anchorOffset).toBe(4);
});

it('removes the default browser caret when a whole block is selected', async () => {
  const { page, line } = leaveSelection(1);
  slide.focus();
  await Promise.resolve();
  rootEditor.update(
    () => {
      const block = $getRoot().getFirstChildOrThrow();
      const selection = $createNodeSelection();
      selection.add(block.getKey());
      $setSelection(selection);
    },
    { discrete: true, tag: SKIP_DOM_SELECTION_TAG },
  );
  dialog.focus();
  page.collapse(line, 0);
  slide.focus();
  await Promise.resolve();
  expect(page.rangeCount).toBe(0);
  expect(
    rootEditor.getEditorState().read(() => $isNodeSelection($getSelection())),
  ).toBe(true);
});
