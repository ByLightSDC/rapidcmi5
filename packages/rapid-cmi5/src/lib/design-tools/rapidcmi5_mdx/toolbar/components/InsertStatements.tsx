import { $createDirectiveNode } from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';

import { ContainerDirective } from 'mdast-util-directive';

import {
  StatementsSettings,
  StatementPreset,
  DEFAULT_STATEMENT,
} from '@rapid-cmi5/ui';
import { useLayoutDialog } from './useLayoutDialog';
import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';

/** Gives the action that asks for a layout and inserts statements, and its form. */
export const useInsertStatements = () => {
  const { target, selectLayout, close } = useLayoutDialog();
  const selectionHelper = useSelectionHelper();

  /**
   * Inserts default Statements at the current selection.
   * Re-focuses the editor so Lexical restores its last known selection,
   * then runs the insert inside that callback.
   */
  const insertAtSelection = (preset: string) => {
    if (!target) return;
    const { editor, makeRoom } = target;
    makeRoom?.();

    editor.focus(() => {
      editor.update(() => {
        let selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;

        selection = selectionHelper.getInsertSelection(selection);

        // create statements node
        const mdastStatements: ContainerDirective = {
          type: 'containerDirective',
          name: 'statements',
          attributes: {
            preset,
          },
          children: [
            {
              type: 'containerDirective',
              name: 'statement',
              attributes: {},
              children: [
                ...(preset === '5'
                  ? [
                      {
                        type: 'heading' as const,
                        depth: 3 as const,
                        children: [
                          { type: 'text' as const, value: 'Key point' },
                        ],
                      },
                    ]
                  : []),
                {
                  type: 'paragraph',
                  children: [
                    {
                      type: 'text',
                      value: DEFAULT_STATEMENT,
                    },
                  ],
                },
              ],
            },
          ],
        };

        const statementsNode = $createDirectiveNode(mdastStatements);
        selection.insertNodes([statementsNode]);
      });
    });
  };

  /**
   * Saves changes by inserting new node.
   */
  const handleSelect = (preset: StatementPreset) => {
    insertAtSelection(preset.id);
    close();
  };

  const form = target && (
    <StatementsSettings handleCancel={close} handleSubmit={handleSelect} />
  );

  return { selectLayout, form };
};
