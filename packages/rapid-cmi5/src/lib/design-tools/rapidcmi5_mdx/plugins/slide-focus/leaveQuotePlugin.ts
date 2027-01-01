import { $isQuoteNode } from '@lexical/rich-text';
import {
  createActiveEditorSubscription$,
  realmPlugin,
} from '@mdxeditor/editor';
import {
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  INSERT_PARAGRAPH_COMMAND,
} from 'lexical';

/** An empty final paragraph lets the author continue outside the quote. */
export const leaveQuotePlugin = realmPlugin({
  init(realm) {
    realm.pub(createActiveEditorSubscription$, (editor) =>
      editor.registerCommand(
        INSERT_PARAGRAPH_COMMAND,
        () => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection) || !selection.isCollapsed())
            return false;
          const line = selection.anchor.getNode();
          if (
            !$isParagraphNode(line) ||
            !line.isEmpty() ||
            line.getNextSibling()
          )
            return false;
          const quote = line.getParent();
          if (!$isQuoteNode(quote)) return false;
          quote.insertAfter(line);
          if (quote.isEmpty()) quote.remove();
          line.selectStart();
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
  },
});
