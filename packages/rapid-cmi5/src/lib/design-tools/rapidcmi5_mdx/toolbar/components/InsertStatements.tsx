import { rootEditor$, $createDirectiveNode } from '@mdxeditor/editor';

import { $getSelection, $isRangeSelection } from 'lexical';
import type { LexicalEditor } from 'lexical';

import { useCellValue } from '@mdxeditor/gurx';

import { ContainerDirective } from 'mdast-util-directive';

import {
  StatementsSettings,
  StatementPreset,
  DEFAULT_STATEMENT,
} from '@rapid-cmi5/ui';
import { useRef, useState } from 'react';
import { useSelectionHelper } from '../../../../hooks/useSelectionHelper';

/** Gives the action that asks for a layout and inserts statements, and its form. */
export const useInsertStatements = () => {
  const editor = useCellValue(rootEditor$) as LexicalEditor | null;
  const selectionHelper = useSelectionHelper();
  const [isConfiguring, setIsConfiguring] = useState(false);
  const makeRoom = useRef<() => void>();

  /**
   * Inserts default Statements at the current selection.
   * Re-focuses the editor so Lexical restores its last known selection,
   * then runs the insert inside that callback.
   */
  const insertAtSelection = (preset: string) => {
    if (!editor) return;
    makeRoom.current?.();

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

  const handleCancel = () => {
    setIsConfiguring(false);
  };

  /**
   * Saves changes by inserting new node.
   */
  const handleSelect = (preset: StatementPreset) => {
    insertAtSelection(preset.id);
    setIsConfiguring(false);
  };

  /**
   * Set flag for configuring layout
   */
  const selectLayout = (beforeInsert?: () => void) => {
    if (!editor) return;
    makeRoom.current = beforeInsert;

    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
        setIsConfiguring(false);
        return;
      }
    });

    setIsConfiguring(true);
  };

  const form = isConfiguring && (
    <StatementsSettings
      handleCancel={handleCancel}
      handleSubmit={handleSelect}
    />
  );

  return { selectLayout, form };
};
