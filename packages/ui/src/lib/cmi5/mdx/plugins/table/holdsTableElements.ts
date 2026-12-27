import { $getNodeByKey, type LexicalEditor, type LexicalNode } from 'lexical';
import { visit } from 'unist-util-visit';

import { holdsMdast } from '../shared/useNestedFieldCapture';
import { isJsxElement } from './cellContents';

/** Checks whether a block holds a table as elements instead of its saved form. */
export const holdsTableElements = (
  parentEditor: LexicalEditor,
  block: LexicalNode,
): boolean =>
  parentEditor.getEditorState().read(() => {
    const node = $getNodeByKey(block.getKey());
    let found = false;
    if (node && holdsMdast(node)) {
      visit(node.getMdastNode(), (child) => {
        found ||= isJsxElement(child) && child.name === 'table';
      });
    }
    return found;
  });
