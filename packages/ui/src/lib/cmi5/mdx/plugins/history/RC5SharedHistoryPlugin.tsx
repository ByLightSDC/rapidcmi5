import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { useCellValue } from '@mdxeditor/gurx';
import { keepStepsApart } from './steps';
import { historyState$ } from './vars';

export const RC5SharedHistoryPlugin = () => {
  const [field] = useLexicalComposerContext();
  const history = useCellValue(historyState$);
  useEffect(() => keepStepsApart(field, history), [field, history]);
  return <HistoryPlugin externalHistoryState={history} />;
};
