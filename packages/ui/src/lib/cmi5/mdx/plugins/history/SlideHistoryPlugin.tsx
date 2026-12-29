import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { historyState$, rootEditor$ } from '@mdxeditor/editor';
import { useCellValue } from '@mdxeditor/gurx';
import { HISTORIC_TAG } from 'lexical';

/** Gives a field the Undo history of the slide. */
export const SlideHistoryPlugin = () => {
  const [field] = useLexicalComposerContext();
  const history = useCellValue(historyState$);
  const slide = useCellValue(rootEditor$);

  // The slide can report its cursor after the author has clicked in the field.
  // It then takes the place of the field in the history, and Undo would go to
  // the slide and leave what the author typed.
  useEffect(
    () =>
      slide?.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
        if (dirtyElements.size > 0 || dirtyLeaves.size > 0) return;
        if (tags.has(HISTORIC_TAG) || history.current?.editor !== slide) return;
        if (field.getRootElement() !== document.activeElement) return;
        history.current = {
          editor: field,
          editorState: field.getEditorState(),
        };
      }),
    [field, history, slide],
  );

  return <HistoryPlugin externalHistoryState={history} />;
};
