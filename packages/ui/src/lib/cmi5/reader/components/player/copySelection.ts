import {
  $createRangeSelectionFromDom,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  getNearestEditorFromDOMNode,
} from 'lexical';

/**
 * Copies what the learner sees selected. A busy page can report a new selection
 * only after the copy. The text editor would then copy the earlier selection, or
 * nothing after a double click. Code has no range in the text around it and copies
 * itself.
 */
export function prepareCopy() {
  const page = document.getSelection();
  const editor = getNearestEditorFromDOMNode(page?.anchorNode ?? null);
  editor?.update(
    () => {
      if ($isRangeSelection($getSelection()))
        $setSelection($createRangeSelectionFromDom(page, editor));
    },
    { discrete: true },
  );
}
