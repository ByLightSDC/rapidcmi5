import React, { useEffect } from 'react';
import { Cell, map, useCellValue, usePublisher } from '@mdxeditor/gurx';
import {
  TableNode,
  activeEditor$,
  iconComponentFor$,
  useTranslation,
} from '@mdxeditor/editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { insertTable$ } from '@rapid-cmi5/ui';

import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

const disableInsertTableButton$ = Cell<boolean>(false, (r) => {
  r.link(
    r.pipe(
      activeEditor$,
      map((editor) =>
        ['td', 'th'].includes(
          editor?.getRootElement()?.parentNode?.nodeName.toLowerCase() ?? '',
        ),
      ),
    ),
    disableInsertTableButton$,
  );
});

/** Gives the action that inserts a table at the cursor. */
export const useInsertTable = () => {
  const insertTable = usePublisher(insertTable$);
  return () => insertTable({ rows: 3, columns: 3 });
};

/**
 * A toolbar button that allows the user to insert a table.
 * For this button to work, you need to have the `tablePlugin` plugin enabled.
 * @group Toolbar Components
 */
export const InsertTable = () => {
  const iconComponentFor = useCellValue(iconComponentFor$);
  const insertTable = useInsertTable();
  const t = useTranslation();

  // Do not allow inserting a table inside a table cell, markdown does not support it
  const isDisabled = useCellValue(disableInsertTableButton$);

  // In a child component
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.registerNodeTransform(TableNode, (node) => {
      // Validate/transform on create
      //if (node.getType() !== 'table') node.remove();
    });
  }, [editor]);

  return (
    <MUIButtonWithTooltip
      title={t('toolbar.table', 'Insert Table')}
      onClick={() => {
        insertTable();
      }}
      {...(isDisabled
        ? { 'aria-disabled': true, 'data-disabled': true, disabled: true }
        : {})}
    >
      {iconComponentFor('table')}
    </MUIButtonWithTooltip>
  );
};
