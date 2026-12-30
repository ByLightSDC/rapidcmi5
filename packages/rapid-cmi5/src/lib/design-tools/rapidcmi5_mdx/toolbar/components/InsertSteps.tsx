import {
  rootEditor$,
  $createDirectiveNode,
  DirectiveNode,
  syntaxExtensions$,
} from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';
import type { LexicalEditor } from 'lexical';
import { useCellValue, useCellValues } from '@mdxeditor/gurx';
import type { BlockContent } from 'mdast';
import { ContainerDirective } from 'mdast-util-directive';
import { convertMarkdownToMdast, DEFAULT_STEPS } from '@rapid-cmi5/ui';

import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';

/** Gives the action that inserts a stepper at the cursor. */
export const useInsertSteps = () => {
  const editor = useCellValue(rootEditor$) as LexicalEditor | null;
  const [syntaxExtensions] = useCellValues(syntaxExtensions$);
  const selectionHelper = useSelectionHelper();

  /**
   * Inserts default Tabs at the current selection
   * If it is NOT empty, nothing is inserted
   */
  const insertAtSelection = () => {
    if (!editor) return;

    editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      if (!selection.isCollapsed()) {
        return; //no applying tab to selection
      }

      selection = selectionHelper.getInsertSelection(selection);

      // create children tabs content nodes
      const theChildMDast = convertMarkdownToMdast(
        DEFAULT_STEPS,
        syntaxExtensions,
      );

      // create tabs node with default style
      const mdastTabs: ContainerDirective = {
        type: 'containerDirective',
        name: 'steps',
        attributes: {
          style: 'margin: 4px;',
        },
        children: (theChildMDast?.children as BlockContent[]) || [],
      };

      const stepsNode = $createDirectiveNode(mdastTabs) as DirectiveNode;
      selection.insertNodes([stepsNode]);
      //REF don't do this unless you want to get the cursor eaten
      //see CCUI-2768, 2779, 2769
      //const insertedKey = tabsNode.getKey();
      //placeCaretInsideDirective(editor, insertedKey);
    });
  };

  return insertAtSelection;
};
