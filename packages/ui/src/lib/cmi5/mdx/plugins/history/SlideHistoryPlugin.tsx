import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { historyState$ } from '@mdxeditor/editor';
import { useCellValue } from '@mdxeditor/gurx';

/** Gives a field the Undo history of the slide. */
export const SlideHistoryPlugin = () => {
  return <HistoryPlugin externalHistoryState={useCellValue(historyState$)} />;
};
