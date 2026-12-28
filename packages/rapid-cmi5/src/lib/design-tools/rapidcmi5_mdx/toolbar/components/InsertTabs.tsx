import {
  rootEditor$,
  $createDirectiveNode,
  DirectiveNode,
  syntaxExtensions$,
} from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';
import type { LexicalEditor } from 'lexical';

import { useCellValue, useCellValues } from '@mdxeditor/gurx';

import TabIcon from '@mui/icons-material/Tab';

import type { BlockContent } from 'mdast';
import { ContainerDirective } from 'mdast-util-directive';

import { convertMarkdownToMdast, DEFAULT_TABS } from '@rapid-cmi5/ui';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';
import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';

/** Gives the action that inserts tabs at the cursor. */
export const useInsertTabs = () => {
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
        DEFAULT_TABS,
        syntaxExtensions,
      );

      // create tabs node with default style
      const mdastTabs: ContainerDirective = {
        type: 'containerDirective',
        name: 'tabs',
        attributes: {
          style: 'margin: 4px;',
        },
        children: (theChildMDast?.children as BlockContent[]) || [],
      };

      const tabsNode = $createDirectiveNode(mdastTabs) as DirectiveNode;
      selection.insertNodes([tabsNode]);
      //REF don't do this unless you want to get the cursor eaten
      //see CCUI-2768, 2779, 2769
      //const insertedKey = tabsNode.getKey();
      //placeCaretInsideDirective(editor, insertedKey);
    });
  };

  return insertAtSelection;
};

/**
 * A toolbar button component that inserts a tab structure into the editor.
 * @component
 * @returns A button with a tooltip labeled "Tabs" and a tab icon.
 */
export const InsertTabs = () => {
  const insertAtSelection = useInsertTabs();

  return (
    <MUIButtonWithTooltip
      title="Insert Tabs"
      aria-label="insert-tabs"
      onClick={() => {
        insertAtSelection();
      }}
    >
      <TabIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
