import { activeEditor$ } from '@mdxeditor/editor';
import { useCellValue } from '@mdxeditor/gurx';
import type { LexicalEditor } from 'lexical';
import { useState } from 'react';

/** Keep the originating field while a layout dialog or an upload has focus. */
export function useLayoutDialog() {
  const editor = useCellValue(activeEditor$);
  const [target, setTarget] = useState<{
    editor: LexicalEditor;
    makeRoom?: () => void;
  }>();

  const selectLayout = (makeRoom?: () => void) => {
    if (editor) setTarget({ editor, makeRoom });
  };

  return { target, selectLayout, close: () => setTarget(undefined) };
}
