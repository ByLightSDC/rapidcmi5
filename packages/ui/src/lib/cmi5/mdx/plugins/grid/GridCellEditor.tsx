import {
  DirectiveEditorProps,
  NestedLexicalEditor,
  readOnly$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { useMemo, useState } from 'react';
import { ContainerDirective } from 'mdast-util-directive';
import { GridCellDirectiveNode } from './types';
import { Box, useTheme } from '@mui/material';
import { editorInPlayback$ } from '../../state/vars';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';
import { BlockTools } from '../../components/BlockTools';
import {
  TextAlign,
  useScopedAlignmentStyles,
} from '../shared/useScopedAlignmentStyles';
import { useFocusWithin } from '../shared/useFocusWithin';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';

/**
 * Grid Cell Editor for the Grid Layout plugin.
 * Renders a single cell within a grid container with a nested editor.
 * Cells automatically fill equal-width columns in the parent grid.
 */
export const GridCellEditor: React.FC<
  DirectiveEditorProps<GridCellDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const [cellIndex, setCellIndex] = useState(-1);
  const { isFocused, ref: contentRef } = useFocusWithin<HTMLDivElement>();
  const updateMdastNode = useMdastNodeUpdater();
  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);

  const rawTextAlign = mdastNode.attributes?.textAlign;
  const textAlign: TextAlign =
    rawTextAlign === 'center' || rawTextAlign === 'right'
      ? rawTextAlign
      : 'left';
  const { scopedClass, alignmentStyles } = useScopedAlignmentStyles(
    textAlign,
    'grid-cell',
  );

  /**
   * Determine cell index for accessibility labels
   */
  useMemo(() => {
    parentEditor.update(() => {
      let myCellIndex = -1;
      const parentKeys = lexicalNode.getParent()?.getChildrenKeys();
      if (parentKeys) {
        myCellIndex = parentKeys?.indexOf(lexicalNode.getKey());
        setCellIndex(myCellIndex);
      }
    });
  }, [lexicalNode, parentEditor]);

  const handleAlignmentChange = (value: 'left' | 'center' | 'right') => {
    updateMdastNode({
      ...mdastNode,
      attributes: {
        ...mdastNode.attributes,
        textAlign: value === 'left' ? undefined : value,
      },
    });
  };

  return (
    <Box
      ref={contentRef}
      sx={{
        minHeight: '60px',
        border: 1,
        borderColor: isFocused && !isPlayback ? 'primary.main' : 'divider',
        borderRadius: 1.5,
        p: 1,
        '&:hover': isPlayback ? undefined : { borderColor: 'primary.main' },
      }}
      role="gridcell"
      aria-label={`Grid cell ${cellIndex + 1}`}
    >
      {/* Scoped flex layout CSS (only when alignment is non-default) */}
      {alignmentStyles}

      {isFocused && !isPlayback && (
        <BlockTools
          sx={{
            // The cell has no position of its own, so these start at the left
            // of the grid, away from the grid's buttons at the right. In a grid
            // below 250px wide they go to a second row. The percentage of a
            // margin is that of the width.
            right: 'auto',
            left: 0,
            marginTop: 'clamp(0px, (250px - 100%) * 999, 34px)',
          }}
        >
          <AlignmentToolbarControls
            currentAlignment={textAlign}
            onAlignmentChange={handleAlignmentChange}
            disabled={readOnly}
          />
        </BlockTools>
      )}

      <RC5NestedLexicalEditor<ContainerDirective>
        block={true}
        getContent={(node) => node.children}
        getUpdatedMdastNode={(node, children: any) => ({
          ...node,
          children,
        })}
        contentEditableProps={{
          className: scopedClass,
          'aria-label': `Grid cell ${cellIndex + 1} content`,
        }}
      />
    </Box>
  );
};
