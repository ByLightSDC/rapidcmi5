import { createEditor, LexicalEditor, SELECTION_CHANGE_COMMAND } from 'lexical';

import { onSelectionWithoutFocus } from './slideFocusPlugin';

let rootEditor: LexicalEditor;
let slide: HTMLElement;
let nestedField: HTMLElement;
let dialog: HTMLElement;
let callback: jest.Mock;

beforeEach(() => {
  document.body.innerHTML =
    '<div id="slide" tabindex="0"><p>Text</p><input /></div><button></button>';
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
