import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { $createParagraphNode, RootNode } from 'lexical';
import {
  $isDirectiveNode,
  addComposerChild$,
  createRootEditorSubscription$,
  realmPlugin,
} from '@mdxeditor/editor';
import { useCellValue } from '@mdxeditor/gurx';
import { keepStepsApart } from './steps';
import { slideHistory$ } from './vars';

/** Keeps the steps of an editor apart from those of the others on the slide. */
const KeepStepsApart = () => {
  const [editor] = useLexicalComposerContext();
  const history = useCellValue(slideHistory$);
  useEffect(() => keepStepsApart(editor, history), [editor, history]);
  return null;
};

/** Gives a field the Undo history of the slide. */
export const SlideHistoryPlugin = () => (
  <>
    <HistoryPlugin externalHistoryState={useCellValue(slideHistory$)} />
    <KeepStepsApart />
  </>
);

/**
 * Lets the slide and the fields of its blocks share one Undo history. The slide
 * takes part by itself, because the removal of its last field is a step too.
 */
export const slideHistoryPlugin = realmPlugin({
  init(realm) {
    realm.pub(addComposerChild$, KeepStepsApart);
    // Otherwise the Markdown exporter adds the trailing paragraph in a second edit.
    realm.pub(createRootEditorSubscription$, (editor) =>
      editor.registerNodeTransform(RootNode, (root) => {
        if ($isDirectiveNode(root.getLastChild()))
          root.append($createParagraphNode());
      }),
    );
  },
});
