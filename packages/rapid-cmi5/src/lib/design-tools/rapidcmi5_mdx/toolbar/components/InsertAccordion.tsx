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

import ViewStreamIcon from '@mui/icons-material/ViewStream';
import { convertMarkdownToMdast } from '@rapid-cmi5/ui';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';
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
  const editor = useCellValue(rootEditor$) as LexicalEditor | null;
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
          style: 'margin: 4px;',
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

/**
 * A toolbar button component that inserts an accordion structure into the editor.
 * @component
 * @returns A button with a tooltip labeled "Accordion" and an Accordion icon.
 */
export const InsertAccordion = () => {
  const insertAtSelection = useInsertAccordion();

  return (
    <MUIButtonWithTooltip
      title="Insert Accordion"
      aria-label="insert-accordion"
      onClick={() => {
        insertAtSelection();
      }}
    >
      <ViewStreamIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
