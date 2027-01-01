import {
  edit,
  EDITABLE,
  editor,
  getLexicalEditor,
  setUpEditor,
  withSlide,
} from '../../../bugCases/editorHarness.spec.helper';

setUpEditor({ plugins: ['listFormatting'] });

it.each([
  ['Enter', 'One', 1, '* O\n* Nne\n\n  More\n\n  Last'],
  ['Enter', 'More', 2, '* One\n\n  Mo\n* Nre\n\n  Last'],
  ['Backspace', 'More', 0, '* OneMore\n\n  Last'],
] as const)(
  '%s in %s keeps the following paragraphs',
  async (key, word, offset, expected) => {
    await withSlide(
      '* One\n\n  More\n\n  Last',
      async ({ container, getMarkdown }) => {
        const root = container.querySelector(EDITABLE);
        const instance = getLexicalEditor(root);
        await edit(root, () => {
          const node = editor
            .$getRoot()
            .getAllTextNodes()
            .find((text) => text.getTextContent() === word);
          if (!node) throw new Error('Missing list text');
          node.select(offset, offset);
          if (key === 'Enter') {
            instance.dispatchCommand(
              editor.INSERT_PARAGRAPH_COMMAND,
              undefined,
            );
            const cursor = editor.$getSelection();
            if (!editor.$isRangeSelection(cursor))
              throw new Error('Missing cursor');
            cursor.insertText('N');
          } else
            instance.dispatchCommand(editor.DELETE_CHARACTER_COMMAND, true);
        });
        expect(getMarkdown()).toBe(expected);
      },
    );
  },
);
