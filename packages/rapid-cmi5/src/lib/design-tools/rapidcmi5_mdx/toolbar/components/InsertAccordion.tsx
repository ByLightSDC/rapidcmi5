import {
  activeEditor$,
  $createDirectiveNode,
  DirectiveNode,
  syntaxExtensions$,
} from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';
import { useCellValue, useCellValues } from '@mdxeditor/gurx';
import type { BlockContent } from 'mdast';
import { ContainerDirective } from 'mdast-util-directive';

import { convertMarkdownToMdast, defaultBlockStyle } from '@rapid-cmi5/ui';
import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';

/** The first line return is REQUIRED!!!! */
const DEFAULT_ACCORDION = `
:::accordionContent{title="Accordion 1 Title"}

Accordion 1 Content Goes Here
:::

:::accordionContent{title="Accordion 2 Title"}

Accordion 2 Content Goes Here
:::

:::accordionContent{title="Accordion 3 Title"}

Accordion 3 Content Goes Here
:::`;

/** Gives the action that inserts an accordion at the cursor. */
export const useInsertAccordion = () => {
  const editor = useCellValue(activeEditor$);
  const [syntaxExtensions] = useCellValues(syntaxExtensions$);
  const selectionHelper = useSelectionHelper();
  /**
   * Inserts default Accordion at the current selection
   * If it is NOT empty, nothing is inserted
   */
  const insertAtSelection = () => {
    if (!editor) return;

    editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      if (!selection.isCollapsed()) {
        return; //no applying accordion to selection
      }

      selection = selectionHelper.getInsertSelection(selection);

      const theChildMDast = convertMarkdownToMdast(
        DEFAULT_ACCORDION,
        syntaxExtensions,
      );

      const mdastAccordion: ContainerDirective = {
        type: 'containerDirective',
        name: 'accordion',
        attributes: {
          style: defaultBlockStyle,
        },
        children: (theChildMDast?.children as BlockContent[]) || [],
      };

      const accordionNode = $createDirectiveNode(
        mdastAccordion,
      ) as DirectiveNode;
      selection.insertNodes([accordionNode]);
    });
  };

  return insertAtSelection;
};
