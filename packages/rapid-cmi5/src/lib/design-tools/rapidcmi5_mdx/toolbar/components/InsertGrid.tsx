import {
  activeEditor$,
  $createDirectiveNode,
  DirectiveNode,
  syntaxExtensions$,
} from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';

import { useCellValue, useCellValues } from '@mdxeditor/gurx';

import { convertMarkdownToMdast } from '@rapid-cmi5/ui';

import type { BlockContent } from 'mdast';
import { ContainerDirective } from 'mdast-util-directive';
import { DEFAULT_GRID } from '@rapid-cmi5/ui';

import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';

/** Gives the action that inserts a layout grid at the cursor. */
export const useInsertGrid = () => {
  const editor = useCellValue(activeEditor$);
  const [syntaxExtensions] = useCellValues(syntaxExtensions$);
  const selectionHelper = useSelectionHelper();
  const insertAtSelection = () => {
    if (!editor) return;

    editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      if (!selection.isCollapsed()) {
        return; // No applying grid to selection
      }

      selection = selectionHelper.getInsertSelection(selection);

      // Create children grid cell nodes
      const theChildMDast = convertMarkdownToMdast(
        DEFAULT_GRID,
        syntaxExtensions,
      );

      // Create grid container node with default style
      const mdastGrid: ContainerDirective = {
        type: 'containerDirective',
        name: 'gridContainer',
        attributes: {
          preset: 'cards',
        },
        children: (theChildMDast?.children as BlockContent[]) || [],
      };

      const gridNode = $createDirectiveNode(mdastGrid) as DirectiveNode;
      selection.insertNodes([gridNode]);
      //REF these lines eat the cursor
      // const insertedKey = gridNode.getKey();
      // placeCaretInsideDirective(editor, insertedKey);
    });
  };

  return insertAtSelection;
};
