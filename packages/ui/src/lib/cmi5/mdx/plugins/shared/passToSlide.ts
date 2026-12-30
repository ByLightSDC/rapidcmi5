import { NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
import { EditorUpdateOptions, HISTORIC_TAG, LexicalEditor } from 'lexical';

/** Marks an update that only passes on what the fields of a block show. */
export const PASS_ON_TAG = 'pass-on';

/** Lists an editor and the editors around it, up to the slide. */
export function editorsAround(editor: LexicalEditor): LexicalEditor[] {
  const outer = editor._parentEditor;
  return outer ? [editor, ...editorsAround(outer)] : [editor];
}

/** The editor around a field that draws or tells its listeners right now. */
export const editorAtWork = (parentEditor: LexicalEditor) =>
  editorsAround(parentEditor).find((editor) => editor._updating);

/**
 * Makes a change now, or after the editor around a field that draws right now.
 * A block that goes away takes the focus from its field while Lexical draws, and
 * any other change at that moment would break the drawing. The history has its
 * step for what is drawn before this change follows.
 */
export function afterDrawing(parentEditor: LexicalEditor, change: () => void) {
  const drawing = editorAtWork(parentEditor);
  if (!drawing) {
    change();
    return;
  }
  const end = drawing.registerUpdateListener(() => {
    end();
    change();
  });
}

/**
 * Passes what a field shows to the slide. Unless other tags are given, the author
 * did not change anything here, so it adds no step for Undo in any of the editors.
 */
export function passToSlide(
  field: LexicalEditor,
  tag: EditorUpdateOptions['tag'] = [HISTORIC_TAG, PASS_ON_TAG],
) {
  const editors = editorsAround(field);
  const options: EditorUpdateOptions = { tag };
  // Each editor writes itself into the one around it, the innermost first. That
  // one tells the next at once, so an update of every editor further out holds
  // what arrives there. Without it Lexical refuses the change in a section that
  // is inside another section.
  editors.slice(0, -1).forEach((inner, index) => {
    const pass = editors.slice(index + 1).reduce(
      (change, outer) => () => outer.update(change, options),
      () => {
        inner.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
      },
    );
    pass();
  });
}
