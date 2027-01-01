import { LinkNode } from '@lexical/link';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { LexicalNestedComposer } from '@lexical/react/LexicalNestedComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import * as RadixPopover from '@radix-ui/react-popover';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  BetweenVerticalStart,
  BetweenVerticalEnd,
  BetweenHorizontalStart,
  BetweenHorizontalEnd,
  Trash2,
  GripVertical,
  GripHorizontal,
  Palette,
  Plus,
  Columns2,
  Rows2,
} from 'lucide-react';
import { EditorIcon } from '../../../../styles/theme/EditorIcon';
import { controlSizes } from '../../../../styles/theme/controls';
import { blockLayout } from '../../../../styles/theme/blocks';
import {
  tableDefaults,
  tableHeaderLayout,
} from '../../../../styles/theme/tables';
import { Box, Divider, Stack, IconButton } from '@mui/material';
import { createPortal } from 'react-dom';
import { BlockHeader } from '../../components/BlockHeader';
import { BlockPropertiesContext } from '../../components/BlockProperties';
import { ToolbarButton } from '../../../../inputs/buttons/ToolButton';
import { useButtonKeys } from '../shared/useButtonKeys';

import { CommentNode } from '../html/CommentNode';
import { useToaster } from '../../../../utility/useToaster';
import { useFocusWithin } from '../shared/useFocusWithin';
import {
  lockUnreadEditor,
  UnreadContentMessage,
  watchContentLoad,
} from '../shared/unreadContent';
import { isFollowing } from '../shared/followUndo';
import {
  editorsAround,
  PASS_ON_TAG,
  passToSlide,
  afterDrawing,
} from '../shared/passToSlide';
import {
  holdsMdast,
  isSection,
  useNestedFieldCapture,
} from '../shared/useNestedFieldCapture';
import {
  useScopedAlignmentStyles,
  TextAlign,
} from '../shared/useScopedAlignmentStyles';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';
import { BlockTools } from '../../components/BlockTools';
import { removeBlock } from '../../components/removeBlock';
import {
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
  $setSelection,
  BLUR_COMMAND,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_LOW,
  EditorState,
  FOCUS_COMMAND,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  LexicalEditor,
  LexicalNode,
  SKIP_DOM_SELECTION_TAG,
  UNDO_COMMAND,
  createEditor,
} from 'lexical';
import type { Properties } from 'hast';
import * as Mdast from 'mdast';
import React, {
  ElementType,
  useEffect,
  useState,
  useRef,
  useLayoutEffect,
  useMemo,
} from 'react';
import {
  resolveLessonThemeCSS,
  resolveBlockMaxWidth,
} from '../../../../styles/lessonThemeStyles';
import { useBlockColour } from '../../components/BlockSurface';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { useCoursePresentation } from '../../contexts/PresentationContext';
import {
  createHistory$,
  historyState$ as fieldHistoryState$,
} from '../history/vars';
import { tellSteps } from '../history/steps';
import { hasImplicitHeading, tableGrid } from './tableGrid';
import { TableNode } from './TableNode';

import {
  HistoryPlugin,
  HistoryState,
} from '@lexical/react/LexicalHistoryPlugin';
import { mergeRegister } from '@lexical/utils';
import * as RadixToolbar from '@radix-ui/react-toolbar';
import classNames from 'classnames';
import styles from './styles/table.module.css';
import { v4 as uuidv4 } from 'uuid';

import {
  NESTED_EDITOR_UPDATED_COMMAND,
  activeEditor$,
  historyState$,
  codeBlockEditorDescriptors$,
  directiveDescriptors$,
  editorRootElementRef$,
  exportLexicalTreeToMdast,
  exportVisitors$,
  importMdastTreeToLexical,
  importVisitors$,
  isPartOftheEditorUI,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  lexicalTheme,
  readOnly$,
  rootEditor$,
  useTranslation,
  usedLexicalNodes$,
} from '@mdxeditor/editor';
import { useCellValues, useRealm } from '@mdxeditor/gurx';

import ColorPickerButton from './ColorPickerButton';
import { TableStyleDialog } from './TableStyleDialog';
import {
  cellContentsForEditor,
  cellContentsFromBlocks,
  readStoredMedia,
} from './cellContents';
import { editorInPlayback$, tableCellSelection$ } from '../../state/vars';
import { takeFieldDrafts } from '../../../../forms/autoSave';

// helper to extract background color
const getBackgroundColor = (cell: any): string => {
  const style = cell.data?.hProperties?.style;
  if (typeof style === 'string') {
    // simple parse for "background-color: #xyz;"
    const match = style.match(/background-color:\s*([^;]+)/i);
    if (match) return match[1].trim();
  }
  return 'transparent';
};

/**
 * Parses a CSS string to find table styles (border and radius).
 * Returns a React.CSSProperties object.
 */
const getTableStyles = (
  styleString: string | undefined,
): React.CSSProperties | undefined => {
  if (!styleString) return undefined;

  const styles: React.CSSProperties = {};

  // 1. Extract Border
  let borderShorthand = undefined;

  const widthMatch = styleString.match(/border-width:\s*([^;]+)/i);
  const styleMatch = styleString.match(/border-style:\s*([^;]+)/i);
  const colorMatch = styleString.match(/border-color:\s*([^;]+)/i);

  if (widthMatch || styleMatch || colorMatch) {
    const w = widthMatch ? widthMatch[1].trim() : blockLayout.padding.none;
    const s = styleMatch ? styleMatch[1].trim() : 'solid';
    const c = colorMatch ? colorMatch[1].trim() : 'transparent';

    // Only apply if width is non-zero
    if (parseFloat(w) !== 0) {
      borderShorthand = `${w} ${s} ${c}`;
    }
  } else {
    // Fallback to shorthand
    const shorthandMatch = styleString.match(/border:\s*([^;]+)/i);
    if (shorthandMatch) {
      borderShorthand = shorthandMatch[1].trim();
    }
  }

  if (borderShorthand) {
    styles.border = borderShorthand;
  }

  // 2. Extract Radius
  const radiusMatch = styleString.match(/border-radius:\s*([^;]+)/i);
  if (radiusMatch) {
    styles.borderRadius = radiusMatch[1].trim();
    styles.borderCollapse = 'separate';
    styles.borderSpacing = '0';
    styles.overflow = 'hidden';
  }

  // 3. Extract Shadow
  const shadowMatch = styleString.match(/box-shadow:\s*([^;]+)/i);
  if (shadowMatch) {
    styles.boxShadow = shadowMatch[1].trim();
  }

  return Object.keys(styles).length > 0 ? styles : undefined;
};

/**
 * Returns the element type for the cell based on the rowIndex
 *
 * If the rowIndex is 0, it returns 'th' for the header cell
 * Otherwise, it returns 'td' for the data cell
 */
const getCellType = (rowIndex: number): ElementType => {
  if (rowIndex === 0) {
    return 'th';
  }
  return 'td';
};

const AlignToTailwindClassMap = {
  center: styles['centeredCell'],
  left: styles['leftAlignedCell'],
  right: styles['rightAlignedCell'],
};

/**
 * Gives Undo the table in a block as it is before a change. The history that a
 * block shares with the slide can hold the slide alone by then. Changes that
 * follow each other at once are one step, which began with the first of them.
 */
function keepForUndo(parentEditor: LexicalEditor) {
  if (!parentEditor._parentEditor || parentEditor._pendingEditorState) return;
  parentEditor.update(
    () => {
      $getRoot().markDirty();
    },
    { discrete: true, tag: [HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG] },
  );
}

/** Changes a table and tells the block that holds it, so that the slide has the change. */
function updateTable(parentEditor: LexicalEditor, change: () => void) {
  keepForUndo(parentEditor);
  parentEditor.update(change, {
    onUpdate: () => {
      parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
    },
  });
}

/** Tells if a node holds the same. A block is also written anew without a change. */
const isSameNode = (before: LexicalNode | undefined, now: LexicalNode) =>
  before === now ||
  (!!before &&
    holdsMdast(before) &&
    holdsMdast(now) &&
    JSON.stringify(before.getMdastNode()) ===
      JSON.stringify(now.getMdastNode()));

/**
 * Counts the presses of Undo that take back a change of a table, which can follow
 * steps without any change. There are none if another change comes first.
 */
function undosOfTable(steps: HistoryState['undoStack'], table: TableNode) {
  const contentIn = (state: EditorState) =>
    state.read(() => {
      const node = $getNodeByKey<TableNode>(table.getKey());
      return JSON.stringify(node?.getMdastNode());
    });
  const latest = [...steps].reverse();
  const index = latest.findIndex(({ editor, editorState }) => {
    const before = editorState._nodeMap;
    const now = editor.getEditorState()._nodeMap;
    return [...now].some(([key, node]) => !isSameNode(before.get(key), node));
  });
  const step = latest[index];
  const before = step && contentIn(step.editorState);
  // When the table has just been inserted, it has no previous content.
  return step && before !== contentIn(step.editor.getEditorState())
    ? index + 1
    : 0;
}

export interface TableEditorProps {
  parentEditor: LexicalEditor;
  lexicalTable: TableNode;
  mdastNode: Mdast.Table;
}

export const TableEditor: React.FC<TableEditorProps> = ({
  mdastNode,
  parentEditor,
  lexicalTable,
}) => {
  const [activeCell, setActiveCell] = React.useState<[number, number] | null>(
    null,
  );

  const [readOnly, isPlayback] = useCellValues(readOnly$, editorInPlayback$);
  const rows = mdastNode.children;
  const implicitHeading = useMemo(() => hasImplicitHeading(rows), [rows]);
  const grid = useMemo(() => tableGrid(rows), [rows]);
  const displayToaster = useToaster();
  const warned = useRef(false);
  useEffect(() => {
    if (mdastNode.data?.flattened && !warned.current && !readOnly) {
      warned.current = true;
      displayToaster({
        message: 'Some table content was pasted as text. Check the cells.',
        severity: 'info',
      });
    }
  }, [displayToaster, mdastNode, readOnly]);
  const { rc5Theme } = useCoursePresentation();

  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  const blockPadding = resolvedThemeCSS
    ? (resolvedThemeCSS.blockPadding ?? blockLayout.padding.none)
    : blockLayout.padding.medium;

  const [contentWidth, setContentWidth] = useState<
    ContentWidthEnum | undefined
  >(
    mdastNode.data?.hProperties?.['contentWidth'] as
      | ContentWidthEnum
      | undefined,
  );
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);

  useEffect(() => {
    setContentWidth(
      mdastNode.data?.hProperties?.['contentWidth'] as
        | ContentWidthEnum
        | undefined,
    );
  }, [mdastNode]);

  const isReadOnly = useMemo(() => {
    return readOnly || isPlayback;
  }, [readOnly, isPlayback]);

  const getCellKey = React.useMemo(() => {
    return (cell: Mdast.TableCell & { __cacheKey?: string }) => {
      if (!cell.__cacheKey) {
        cell.__cacheKey = uuidv4();
      }
      return cell.__cacheKey;
    };
  }, []);

  const setActiveCellWithBoundaries = React.useCallback(
    (cell: [number, number] | null) => {
      const rows = lexicalTable.getMdastNode().children;

      if (cell === null) {
        setActiveCell(null);
        return;
      }
      let [colIndex, rowIndex] = cell;

      // overflow columns
      while (
        rowIndex >= 0 &&
        rowIndex < rows.length &&
        colIndex >= rows[rowIndex].children.length
      ) {
        colIndex = 0;
        rowIndex++;
      }

      // underflow columns
      while (colIndex < 0 && rowIndex > 0) {
        rowIndex -= 1;
        colIndex = rows[rowIndex].children.length - 1;
      }

      if (rowIndex > lexicalTable.getRowCount() - 1) {
        setActiveCell(null);
        parentEditor.update(() => {
          const nextSibling = lexicalTable.getLatest().getNextSibling();
          if (nextSibling) {
            lexicalTable.getLatest().selectNext();
          } else {
            const newParagraph = $createParagraphNode();
            lexicalTable.insertAfter(newParagraph);
            newParagraph.select();
          }
        });
        return;
      }

      if (rowIndex < 0 || colIndex < 0) {
        setActiveCell(null);
        parentEditor.update(() => {
          lexicalTable.getLatest().selectPrevious();
        });
        return;
      }

      setActiveCell([colIndex, rowIndex]);
    },
    [lexicalTable, parentEditor],
  );

  React.useEffect(() => {
    lexicalTable.focusEmitter.subscribe(setActiveCellWithBoundaries);
  }, [lexicalTable, setActiveCellWithBoundaries]);

  // A section keeps the original Markdown until an edit. Sending a table through
  // the section on mount would turn its conversion to HTML into an Undo step.
  React.useEffect(() => {
    if (!mdastNode.data?.isStoredHtml && !isSection(parentEditor))
      passToSlide(parentEditor);
  }, []);

  // Undo and Redo bring back one editor at a time, either a field or what is
  // around it. The slide then takes what came back in a field. A field inside of
  // it can still show newer text, which must not replace what came back.
  React.useEffect(() => {
    const fields = editorsAround(parentEditor).slice(0, -1);
    return mergeRegister(
      ...fields.map((field) =>
        field.registerUpdateListener(({ dirtyElements, tags }) => {
          // Undo first reports the text that it is about to replace, in which
          // nothing changed. Only the text that comes back is passed on.
          if (
            dirtyElements.size > 0 &&
            tags.has(HISTORIC_TAG) &&
            !tags.has(PASS_ON_TAG) &&
            !isFollowing(field)
          ) {
            passToSlide(field);
          }
        }),
      ),
    );
  }, [parentEditor]);

  const addRowToBottom = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      updateTable(parentEditor, () => {
        setActiveCell([0, lexicalTable.addRowToBottom()]);
      });
    },
    [parentEditor, lexicalTable],
  );

  // adds column to the right and focuses the top cell of it
  const addColumnToRight = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      updateTable(parentEditor, () => {
        lexicalTable.addColumnToRight();
        setActiveCell([lexicalTable.getColCount(), 0]);
      });
    },
    [parentEditor, lexicalTable],
  );

  const [highlightedCoordinates, setHighlightedCoordinates] = React.useState<
    [number, number]
  >([-1, -1]);

  const onTableMouseOver = React.useCallback(
    (e: React.MouseEvent<HTMLTableElement>) => {
      let tableCell = e.target as HTMLElement | null;

      while (tableCell && !['TH', 'TD'].includes(tableCell.tagName)) {
        if (tableCell === e.currentTarget) {
          return;
        }

        tableCell = tableCell.parentElement;
      }
      if (tableCell === null) return;

      // Row gutter cell — show row indicator, clear col
      const rowTrigger = tableCell.getAttribute('data-row-trigger');
      if (rowTrigger !== null) {
        setHighlightedCoordinates([-1, parseInt(rowTrigger, 10)]);
        return;
      }

      // Column trigger cell (thead) — show col indicator, clear row
      const colTrigger = tableCell.getAttribute('data-col-trigger');
      if (colTrigger !== null) {
        setHighlightedCoordinates([parseInt(colTrigger, 10), -1]);
        return;
      }

      // Other tool cells (add-col, settings, tfoot) — clear everything
      if (tableCell.hasAttribute('data-tool-cell')) {
        setHighlightedCoordinates([-1, -1]);
        return;
      }

      // Regular data cell
      const tableRow = tableCell.parentElement!;
      const tableContainer = tableRow.parentElement!;
      const domColIndex = Array.from(tableRow.children).indexOf(tableCell);
      // Subtract 1 for the row gutter column
      const colIndex =
        tableContainer.tagName === 'TFOOT' ? -1 : domColIndex - 1;
      const rowIndex = Array.from(tableContainer.children).indexOf(tableRow);
      setHighlightedCoordinates([colIndex, rowIndex]);
    },
    [],
  );

  // get striped row settings
  const tableHProps = (mdastNode.data?.hProperties || {}) as Record<
    string,
    any
  >;
  const stripedEnabled = tableHProps['data-striped'] === 'true';
  const stripeOddColor =
    (tableHProps['data-stripe-odd'] as string) || tableDefaults.odd;
  const stripeEvenColor =
    (tableHProps['data-stripe-even'] as string) || tableDefaults.even;

  // get styles to apply to the table
  const tableStyle = tableHProps['style'] as string | undefined;

  // Calculate computed styles (including border and radius)
  const computedTableStyle = getTableStyles(tableStyle);

  // Extract parts for cell perimeter logic
  const fullBorderStyle = computedTableStyle?.border as string | undefined;
  const borderRadius = computedTableStyle?.borderRadius as string | undefined;
  const fullShadowStyle = computedTableStyle?.boxShadow as string | undefined;

  // Determine styles for the <table> element
  // In Edit mode, we strip border/shadow properties so they don't wrap the tool headers.
  const tableElementStyle = React.useMemo(() => {
    if (!computedTableStyle) return undefined;
    if (isReadOnly) return computedTableStyle;

    const editModeStyle = { ...computedTableStyle };
    delete editModeStyle.border;
    delete editModeStyle.borderWidth;
    delete editModeStyle.borderStyle;
    delete editModeStyle.borderColor;
    delete editModeStyle.boxShadow;
    // The corner cells already round their own backgrounds. The row handles sit outside.
    delete editModeStyle.overflow;
    return editModeStyle;
  }, [isReadOnly, computedTableStyle]);

  // --- Shadow Underlay Logic ---
  const tableRef = useRef<HTMLTableElement>(null);
  const [dataArea, setDataArea] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (isReadOnly || !tableRef.current) return;

    const measure = () => {
      if (!tableRef.current) return;
      const table = tableRef.current;

      const thead = table.querySelector('thead');
      const tfoot = table.querySelector('tfoot');

      // 1. Top/Bottom offsets (Header/Footer UI)
      const topOffset = thead ? thead.offsetHeight : 0;
      const bottomOffset = tfoot ? tfoot.offsetHeight : 0;

      // 2. Left/Right offsets (Tool Columns)
      // We inspect the first row of the body to find the tool cells
      const firstRow = table.querySelector('tbody tr:first-child');
      let leftOffset = 0;
      let rightOffset = 0;

      if (firstRow) {
        const firstCell = firstRow.firstElementChild as HTMLElement;
        const lastCell = firstRow.lastElementChild as HTMLElement;

        // Left Tool Cell: usually has 'data-tool-cell' attribute
        if (firstCell && firstCell.hasAttribute('data-tool-cell')) {
          leftOffset = firstCell.offsetWidth;
        }

        // Right Tool Cell (Add Column Button): also has 'data-tool-cell'
        // We ensure it's not the same as the first cell (in case of 1 column + no tools, unlikely but safe)
        if (
          lastCell &&
          lastCell !== firstCell &&
          lastCell.hasAttribute('data-tool-cell')
        ) {
          rightOffset = lastCell.offsetWidth;
        }
      }

      setDataArea({
        top: topOffset,
        left: leftOffset,
        width: table.offsetWidth - leftOffset - rightOffset,
        height: table.offsetHeight - topOffset - bottomOffset,
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tableRef.current);

    return () => observer.disconnect();
  }, [isReadOnly, mdastNode]);

  // remove tool cols in readOnly mode
  return (
    <>
      <div
        className={isReadOnly ? undefined : styles['editingTable']}
        {...(contentWidth !== undefined
          ? { 'data-block-override': 'true' }
          : {})}
        {...(contentWidth !== undefined
          ? {
              style: {
                paddingTop: blockPadding,
                paddingBottom: blockPadding,
                position: 'relative',
                overflow: 'visible',
                '--block-max-width': blockMaxWidth ?? 'none',
              } as React.CSSProperties,
            }
          : {
              style: {
                paddingTop: blockPadding,
                paddingBottom: blockPadding,
                position: 'relative',
                overflow: 'visible',
              },
            })}
      >
        {!isReadOnly && (
          <TableHeader
            parentEditor={parentEditor}
            lexicalTable={lexicalTable}
            contentWidth={contentWidth}
            onContentWidthSave={(newContentWidth) => {
              setContentWidth(newContentWidth);
              updateTable(parentEditor, () => {
                lexicalTable.setContentWidth(newContentWidth);
              });
            }}
            addRow={addRowToBottom}
            addColumn={addColumnToRight}
            onDelete={() => {
              // Undo brings the table back here only while the slide still has it.
              if (isSection(parentEditor) || !parentEditor._parentEditor) {
                removeBlock({ parentEditor, lexicalNode: lexicalTable });
                return;
              }
              updateTable(parentEditor, () => {
                lexicalTable.remove();
                // A cursor kept in the block takes the focus when Undo returns
                // to it. The next click on Undo then leaves the block, which
                // writes it as a new step, and the table never comes back.
                $setSelection(null);
              });
            }}
          />
        )}
        <div
          style={
            blockMaxWidth
              ? { maxWidth: blockMaxWidth, marginInline: 'auto' }
              : undefined
          }
        >
          <div style={{ position: 'relative' }}>
            {/* Shadow Underlay - Only in Edit Mode */}
            {!isReadOnly && fullShadowStyle && dataArea && (
              <div
                style={{
                  position: 'absolute',
                  top: dataArea.top,
                  left: dataArea.left,
                  width: dataArea.width,
                  height: dataArea.height,
                  boxShadow: fullShadowStyle,
                  borderRadius: borderRadius,
                  pointerEvents: 'none',
                  zIndex: 0, // Behind the table cells
                }}
              />
            )}

            <table
              ref={tableRef}
              data-editing={!isReadOnly || undefined}
              className={styles['tableEditor']}
              style={{ ...tableElementStyle, position: 'relative', zIndex: 1 }}
              onMouseOver={onTableMouseOver}
              onMouseLeave={() => {
                setHighlightedCoordinates([-1, -1]);
              }}
            >
              {mdastNode && (
                <>
                  <colgroup>
                    {isReadOnly ? null : <col />}

                    {Array.from({ length: grid.width }, (_, colIndex) => {
                      const align = mdastNode.align ?? [];
                      const currentColumnAlign = align[colIndex] ?? 'left';
                      const className =
                        AlignToTailwindClassMap[currentColumnAlign];
                      return <col key={colIndex} className={className} />;
                    })}

                    {isReadOnly ? null : <col />}
                  </colgroup>

                  {isReadOnly || (
                    <thead>
                      <tr>
                        <th className={styles['tableToolsColumn']}></th>
                        {Array.from({ length: grid.width }, (_, colIndex) => {
                          return (
                            <th key={colIndex} data-col-trigger={colIndex}>
                              <ColumnEditor
                                {...{
                                  setActiveCellWithBoundaries,
                                  parentEditor,
                                  colIndex,
                                  colCount: grid.width,
                                  highlightedCoordinates,
                                  lexicalTable,
                                  align: (mdastNode.align ?? [])[colIndex],
                                }}
                              />
                            </th>
                          );
                        })}

                        <th
                          className={styles['tableToolsColumn']}
                          data-tool-cell={true}
                        >
                          <button
                            type="button"
                            className={styles['addColumnButton']}
                            aria-label="Add column to right"
                            onClick={addColumnToRight}
                          >
                            <Plus size={controlSizes.smallIcon} />
                          </button>
                        </th>
                      </tr>
                    </thead>
                  )}

                  <tbody>
                    {rows.map((row, rowIndex) => {
                      const CellElement = getCellType(rowIndex);
                      // Identify row edges for border application
                      const isFirstRow = rowIndex === 0;
                      const isLastRow =
                        rowIndex === mdastNode.children.length - 1;

                      return (
                        <tr key={rowIndex}>
                          {isReadOnly || (
                            <CellElement
                              className={styles['toolCell']}
                              data-tool-cell
                              data-row-trigger={rowIndex}
                            >
                              <RowEditor
                                {...{
                                  setActiveCellWithBoundaries,
                                  parentEditor,
                                  rowIndex,
                                  rowCount: mdastNode.children.length,
                                  highlightedCoordinates,
                                  lexicalTable,
                                }}
                              />
                            </CellElement>
                          )}
                          {row.children.map((mdastCell, colIndex) => {
                            // Use helper to extract explicit cell color
                            const explicitColor = getBackgroundColor(mdastCell);
                            // Apply stripe color to data rows (rowIndex > 0) when no explicit color is set
                            const stripeColor =
                              stripedEnabled &&
                              rowIndex > 0 &&
                              explicitColor === 'transparent'
                                ? rowIndex % 2 === 1
                                  ? stripeOddColor
                                  : stripeEvenColor
                                : null;
                            const dynamicColor = stripeColor ?? explicitColor;

                            // Determine if this cell needs perimeter borders (Edit mode only)
                            const isFirstCol = colIndex === 0;
                            const isLastCol =
                              colIndex === row.children.length - 1;

                            const perimeterStyle: React.CSSProperties = {};

                            // While editing, we simulate the table border by applying borders to the outer cells.
                            if (!isReadOnly) {
                              // --- 1. Borders ---
                              if (fullBorderStyle) {
                                if (isFirstRow)
                                  perimeterStyle.borderTop = fullBorderStyle;
                                if (isLastRow)
                                  perimeterStyle.borderBottom = fullBorderStyle;
                                if (isFirstCol)
                                  perimeterStyle.borderLeft = fullBorderStyle;
                                if (isLastCol)
                                  perimeterStyle.borderRight = fullBorderStyle;
                              }

                              // --- 2. Radius ---
                              if (borderRadius) {
                                if (isFirstRow && isFirstCol)
                                  perimeterStyle.borderTopLeftRadius =
                                    borderRadius;
                                if (isFirstRow && isLastCol)
                                  perimeterStyle.borderTopRightRadius =
                                    borderRadius;
                                if (isLastRow && isFirstCol)
                                  perimeterStyle.borderBottomLeftRadius =
                                    borderRadius;
                                if (isLastRow && isLastCol)
                                  perimeterStyle.borderBottomRightRadius =
                                    borderRadius;
                              }
                              // --- 3. Shadow is handled by underlay ---
                            }

                            const rawTextAlign = (
                              mdastCell.data?.hProperties as any
                            )?.['data-text-align'];
                            const cellTextAlign: TextAlign =
                              rawTextAlign === 'center' ||
                              rawTextAlign === 'right'
                                ? rawTextAlign
                                : 'left';

                            return (
                              <Cell
                                cellData={
                                  isFirstRow && implicitHeading
                                    ? { ...mdastCell.data, tag: 'th' }
                                    : mdastCell.data
                                }
                                rowSpan={
                                  grid.positions[rowIndex][colIndex].height
                                }
                                align={
                                  mdastNode.align?.[
                                    grid.positions[rowIndex][colIndex].column
                                  ]
                                }
                                textAlign={cellTextAlign}
                                cellBackgroundColor={dynamicColor}
                                perimeterStyle={perimeterStyle}
                                key={getCellKey(mdastCell)}
                                contents={mdastCell.children}
                                setActiveCell={setActiveCellWithBoundaries}
                                {...{
                                  rowIndex,
                                  colIndex,
                                  lexicalTable,
                                  parentEditor,
                                  activeCell: isReadOnly
                                    ? [-1, -1]
                                    : activeCell,
                                }}
                              />
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                  {isReadOnly || (
                    <tfoot>
                      <tr>
                        <th></th>
                        <th colSpan={lexicalTable.getColCount()}>
                          <button
                            type="button"
                            className={styles['addRowButton']}
                            aria-label="Add row to bottom"
                            onClick={addRowToBottom}
                          >
                            <Plus size={controlSizes.smallIcon} />
                          </button>
                        </th>
                        <th></th>
                      </tr>
                    </tfoot>
                  )}
                </>
              )}
            </table>
          </div>
        </div>
      </div>
    </>
  );
};

export interface CellProps {
  cellData?: Mdast.TableCellData;
  rowSpan: number;
  cellBackgroundColor: string;
  perimeterStyle?: React.CSSProperties;
  parentEditor: LexicalEditor;
  lexicalTable: TableNode;
  contents: Mdast.PhrasingContent[];
  colIndex: number;
  rowIndex: number;
  align?: Mdast.AlignType;
  textAlign: TextAlign;
  activeCell: [number, number] | null;
  setActiveCell: (cell: [number, number] | null) => void;
  /** Tells the cell which content its editor holds, and returns if the table needs it. */
  onSave: (contents: Mdast.PhrasingContent[]) => boolean;
  focus: boolean;
}

const joinTexts = (nodes: Mdast.Nodes[]) =>
  nodes.reduce<Mdast.Nodes[]>((joined, node) => {
    const last = joined.at(-1);
    return last?.type === 'text' && node.type === 'text'
      ? [...joined.slice(0, -1), { ...last, value: last.value + node.value }]
      : [...joined, node];
  }, []);

/**
 * Content to compare. Only what was read from the file has a position in it, and
 * an editor can hold one text in several nodes, which are the same in the file.
 */
const textOf = (contents: Mdast.PhrasingContent[]) =>
  JSON.stringify(contents, (key, value) => {
    if (key === 'position') return undefined;
    return key === '' || key === 'children' ? joinTexts(value) : value;
  });

const Cell: React.FC<Omit<CellProps, 'focus' | 'onSave'>> = ({
  align,
  ...props
}) => {
  const { activeCell, setActiveCell } = props;
  const isActive = Boolean(
    activeCell &&
      activeCell[0] === props.colIndex &&
      activeCell[1] === props.rowIndex,
  );

  const [readOnly, rootEditor] = useCellValues(readOnly$, rootEditor$);
  const { isFocused, ref: focusRef } = useFocusWithin<HTMLElement>();

  const className = AlignToTailwindClassMap[align ?? 'left'];
  // The table takes the last color that the author tries when the picker closes, so
  // that looking for a color is one step for Undo.
  const triedColor = useRef<string | null>();
  const [previewColor, setPreviewColor] = useState<string>();
  const currentColor = previewColor ?? props.cellBackgroundColor;
  const surface = useBlockColour(currentColor);
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const CellElement = props.cellData?.tag ?? getCellType(props.rowIndex);

  // Changes the table and leaves the cursor in the cell. The Undo button listens to
  // the editor with the cursor, which does not hear of a step around the cell.
  // A step without a change would stop Undo, and the table can be gone by now.
  const { parentEditor, lexicalTable, colIndex, rowIndex } = props;
  const realm = useRealm();
  const changeCell = React.useCallback(
    (isSet: (attributes: Properties) => boolean, change: () => void) => {
      const cell = parentEditor.getEditorState().read(() => {
        const table = $getNodeByKey<TableNode>(lexicalTable.getKey());
        return table?.getMdastNode().children[rowIndex]?.children[colIndex];
      });
      if (!cell || isSet(cell.data?.hProperties ?? {})) return;
      const tag = SKIP_DOM_SELECTION_TAG;
      keepForUndo(parentEditor);
      parentEditor.update(change, { discrete: true, tag });
      passToSlide(parentEditor, tag);
      realm.getValue(activeEditor$)?.dispatchCommand(CAN_UNDO_COMMAND, true);
    },
    [parentEditor, lexicalTable, colIndex, rowIndex, realm],
  );

  const onPickBgColor = React.useCallback((color: string | null) => {
    triedColor.current = color;
    setPreviewColor(color ?? 'transparent');
  }, []);

  useEffect(() => {
    const color = triedColor.current;
    if (isPickerOpen || color === undefined) return;
    triedColor.current = undefined;
    setPreviewColor(undefined);
    // React cannot show the changed table while it still runs this effect.
    queueMicrotask(() => {
      changeCell(
        // The table writes the color as the last style.
        ({ style = '' }) =>
          color
            ? `; ${style}`.endsWith(`; background-color: ${color}`)
            : !/background-color/i.test(String(style)),
        () => lexicalTable.updateCellBg(colIndex, rowIndex, color),
      );
    });
  }, [isPickerOpen, changeCell, lexicalTable, colIndex, rowIndex]);

  const handleAlignmentChange = React.useCallback(
    (value: 'left' | 'center' | 'right') => {
      changeCell(
        (attributes) => (attributes['data-text-align'] ?? 'left') === value,
        () => lexicalTable.updateCellTextAlign(colIndex, rowIndex, value),
      );
    },
    [changeCell, lexicalTable, colIndex, rowIndex],
  );

  // The editor of a cell reads its text once. Undo and Redo change the text of the
  // table without it, so a new editor then takes the place of the old one.
  const contents = textOf(props.contents);
  const heldContents = useRef(contents);
  const [editorVersion, setEditorVersion] = useState(0);
  useEffect(() => {
    if (heldContents.current === contents) return;
    heldContents.current = contents;
    setEditorVersion((version) => version + 1);
    // The old editor takes the cursor with it, and the next key would then reach
    // no editor.
    if (isFocused) setActiveCell([props.colIndex, props.rowIndex]);
  }, [contents, isFocused, props.colIndex, props.rowIndex, setActiveCell]);
  // Text that the old editor did not pass on is no longer shown. No editor could
  // save it any more, and Undo would wait for it forever.
  const fieldKey = `${props.lexicalTable.getKey()}:cell ${props.rowIndex} ${props.colIndex}`;
  useEffect(() => {
    if (rootEditor && editorVersion > 0) {
      takeFieldDrafts(rootEditor, [fieldKey]);
    }
  }, [editorVersion, fieldKey, rootEditor]);
  const onSave = React.useCallback((saved: Mdast.PhrasingContent[]) => {
    const before = heldContents.current;
    heldContents.current = textOf(saved);
    return heldContents.current !== before;
  }, []);

  return (
    <CellElement
      rowSpan={props.rowSpan > 1 ? props.rowSpan : undefined}
      colSpan={props.cellData?.colSpan}
      scope={props.cellData?.scope}
      ref={focusRef as any}
      className={className}
      data-active={isActive}
      style={{
        position: 'relative',
        backgroundColor:
          CellElement === 'th' && currentColor === 'transparent'
            ? undefined
            : currentColor,
        ...surface?.style,
        ...props.perimeterStyle,
      }}
      onClick={() => {
        setActiveCell([props.colIndex, props.rowIndex]);
      }}
    >
      {(isFocused || isPickerOpen) && !readOnly && (
        <BlockTools
          data-toolbar-item
          onMouseDown={(event) => {
            // The cursor stays in the cell. Events of the picker come here too,
            // although it is elsewhere on the page and needs the focus.
            const { currentTarget: tools, target } = event;
            if (target instanceof Node && tools.contains(target)) {
              event.preventDefault();
            }
          }}
          sx={{
            top: 'auto',
            bottom:
              props.rowIndex === 0
                ? 'calc(100% + var(--rc-touch-height))'
                : '100%',
            // In the first column the tools start at the edge of the table when
            // the cell is narrower. Otherwise they leave the start of the text in
            // the row above free for a click.
            ...(props.colIndex === 0 && {
              left: 0,
              right: 0,
              width: 'max-content',
              justifySelf: 'safe end',
            }),
            zIndex: 10,
          }}
        >
          <ColorPickerButton
            defaultColor={currentColor}
            onColorPicked={onPickBgColor}
            openCallback={setIsPickerOpen}
          />
          <Divider orientation="vertical" />
          <AlignmentToolbarControls
            currentAlignment={props.textAlign}
            onAlignmentChange={handleAlignmentChange}
          />
        </BlockTools>
      )}
      <CellEditor
        {...props}
        key={editorVersion}
        focus={isActive}
        cellBackgroundColor={currentColor}
        onSave={onSave}
      />
    </CellElement>
  );
};

const CellEditor: React.FC<CellProps> = ({
  cellBackgroundColor = 'transparent',
  focus,
  setActiveCell,
  parentEditor,
  lexicalTable,
  contents,
  colIndex,
  rowIndex,
  textAlign,
  onSave,
}) => {
  const [
    importVisitors,
    exportVisitors,
    usedLexicalNodes,
    jsxComponentDescriptors,
    directiveDescriptors,
    codeBlockEditorDescriptors,
    jsxIsAvailable,
    rootEditor,
    createHistory,
    CellSelection,
  ] = useCellValues(
    importVisitors$,
    exportVisitors$,
    usedLexicalNodes$,
    jsxComponentDescriptors$,
    directiveDescriptors$,
    codeBlockEditorDescriptors$,
    jsxIsAvailable$,
    rootEditor$,
    createHistory$,
    tableCellSelection$,
  );

  const displayToaster = useToaster();
  const [{ editor, isUnread, storedMedia }] = React.useState(() => {
    const editor = createEditor({
      nodes: usedLexicalNodes,
      theme: lexicalTheme,
    });
    let storedMedia: ReturnType<typeof readStoredMedia> | undefined;

    let isUnread = false;
    const endWatch = watchContentLoad(editor, () => {
      isUnread = true;
    });
    editor.update(() => {
      importMdastTreeToLexical({
        root: $getRoot(),
        mdastRoot: {
          type: 'root',
          children: [
            {
              type: 'paragraph',
              // An export changes the nodes it reads, so the table keeps its own.
              children: structuredClone(cellContentsForEditor(contents)),
            },
          ],
        },
        visitors: importVisitors,
        jsxComponentDescriptors,
        directiveDescriptors,
        codeBlockEditorDescriptors,
      });
      const mdast = exportLexicalTreeToMdast({
        root: $getRoot(),
        jsxComponentDescriptors,
        visitors: exportVisitors,
        jsxIsAvailable,
      });
      storedMedia = readStoredMedia(contents, mdast.children);
    });
    endWatch();

    return { editor, isUnread, storedMedia };
  });

  const [history] = React.useState(createHistory);
  const realm = useRealm();

  React.useEffect(
    () => (isUnread ? lockUnreadEditor(editor) : undefined),
    [editor, isUnread],
  );

  // The text of a cell is a field of its table, which a capture of the
  // document passes to the table even while the cell has focus.
  const { track: trackCell } = useNestedFieldCapture<Mdast.Table>({
    lexicalNode: lexicalTable,
    parentEditor,
    name: `cell ${rowIndex} ${colIndex}`,
    block: true,
    editor,
    blockContent: (content) =>
      Array.isArray(content)
        ? cellContentsFromBlocks(content, storedMedia)
        : undefined,
    getUpdatedMdastNode: (table, blocks) => {
      const saved = cellContentsFromBlocks(blocks, storedMedia);
      return {
        ...table,
        children: table.children.map((row, index) =>
          index === rowIndex
            ? {
                ...row,
                children: row.children.map((cell, column) =>
                  // The table keeps a cell as it is when its text is the same.
                  column === colIndex && textOf(cell.children) !== textOf(saved)
                    ? { ...cell, children: saved }
                    : cell,
                ),
              }
            : row,
        ),
      };
    },
  });

  const saveAndFocus = React.useCallback(
    (nextCell: [number, number] | null) => {
      editor.getEditorState().read(() => {
        const mdast = exportLexicalTreeToMdast({
          root: $getRoot(),
          jsxComponentDescriptors,
          visitors: exportVisitors,
          jsxIsAvailable,
        });
        const saved = cellContentsFromBlocks(mdast.children, storedMedia);
        // Leaving a cell without a change is no step for Undo, and it keeps Redo.
        const isNew = onSave(saved);
        if (isNew) keepForUndo(parentEditor);
        parentEditor.update(
          () => {
            // Undo can remove the table before the field finishes losing focus.
            const table = $getNodeByKey<TableNode>(lexicalTable.getKey());
            if (!table) return;
            trackCell(table.getMdastNode(), mdast.children);
            if (isNew) {
              table.updateCellContents(colIndex, rowIndex, saved);
            }
          },
          { discrete: true },
        );
        if (!isNew) return;
        parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
      });

      setActiveCell(nextCell);
    },
    [
      colIndex,
      editor,
      exportVisitors,
      jsxComponentDescriptors,
      jsxIsAvailable,
      lexicalTable,
      onSave,
      parentEditor,
      rowIndex,
      setActiveCell,
      storedMedia,
      trackCell,
    ],
  );

  React.useEffect(() => {
    // The history of a cell holds only its text. Without a step in it, Undo takes
    // back a change of the table, but no other, because that can be out of view.
    // Text that Redo can bring back keeps the cursor, because only the cell has it.
    const undosAroundCell = () => {
      // A step of another editor leads to the slide before a new text.
      const steps = [...history.undoStack, ...history.redoStack];
      if (steps.some((step) => step.editor === editor)) return 0;
      const { undoStack } = realm.getValue(
        isSection(parentEditor) ? fieldHistoryState$ : historyState$,
      );
      return undosOfTable(undoStack, lexicalTable);
    };
    return mergeRegister(
      editor.registerCommand(
        SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
        ({ nodes }) => {
          // A table cell holds one line. Refuse the entire paste before
          // replacing a selection or recording an Undo step.
          const hasLongComment = (node: LexicalNode): boolean =>
            node instanceof CommentNode
              ? /[\r\n]/.test(node.getTextContent())
              : $isElementNode(node) && node.getChildren().some(hasLongComment);
          if (nodes.some(hasLongComment)) {
            displayToaster({
              message: 'A comment in a table cell must fit on one line.',
              severity: 'warning',
            });
            return true;
          }
          nodes.forEach((node, index) => {
            if (node instanceof CommentNode && !node.isInline()) {
              nodes[index] = new CommentNode(node.getTextContent(), true);
            }
          });
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (payload) => {
          payload.preventDefault();
          const nextCell: [number, number] = payload.shiftKey
            ? [colIndex - 1, rowIndex]
            : [colIndex + 1, rowIndex];
          saveAndFocus(nextCell);
          return true;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),

      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          setActiveCell([colIndex, rowIndex]);
          tellSteps(editor, history);
          if (undosAroundCell()) {
            editor.dispatchCommand(CAN_UNDO_COMMAND, true);
          }
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),

      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (payload) => {
          payload?.preventDefault();
          const nextCell: [number, number] = payload?.shiftKey
            ? [colIndex, rowIndex - 1]
            : [colIndex, rowIndex + 1];
          saveAndFocus(nextCell);
          return true;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),

      editor.registerCommand(
        UNDO_COMMAND,
        () => {
          const undos = undosAroundCell();
          if (!undos) return false;
          // Each step settles before the next one. A key press between them would
          // make Redo skip the last of them.
          const undo = (left: number) => {
            parentEditor.dispatchCommand(UNDO_COMMAND, undefined);
            if (left > 1) {
              queueMicrotask(() => undo(left - 1));
              return;
            }
            editor.dispatchCommand(CAN_REDO_COMMAND, true);
            // Undo moves the cursor out of the cell. The next press would then change
            // the slide, and a section does not show what changes there.
            if (editorsAround(parentEditor).some(isSection)) {
              queueMicrotask(() => {
                // The row or column of the cursor can be gone with the change.
                if (editor.getRootElement()) editor.focus();
                else setActiveCell([0, 0]);
              });
            }
          };
          undo(undos);
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),

      editor.registerCommand(
        BLUR_COMMAND,
        (payload) => {
          const relatedTarget = payload.relatedTarget as HTMLElement | null;

          if (
            isPartOftheEditorUI(relatedTarget, rootEditor!.getRootElement()!)
          ) {
            return false;
          }
          afterDrawing(parentEditor, () => saveAndFocus(null));
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),

      editor.registerCommand(
        NESTED_EDITOR_UPDATED_COMMAND,
        () => {
          saveAndFocus(null);
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
    );
  }, [
    colIndex,
    displayToaster,
    editor,
    history,
    lexicalTable,
    parentEditor,
    realm,
    rootEditor,
    rowIndex,
    saveAndFocus,
    setActiveCell,
  ]);

  React.useEffect(() => {
    focus && editor.focus();
  }, [focus, editor]);

  const { scopedClass, alignmentStyles } = useScopedAlignmentStyles(
    textAlign,
    `table-cell-${rowIndex}-${colIndex}`,
  );

  return (
    <LexicalNestedComposer initialEditor={editor}>
      {alignmentStyles}
      <RichTextPlugin
        contentEditable={<ContentEditable className={scopedClass} />}
        placeholder={<div></div>}
        ErrorBoundary={LexicalErrorBoundary}
      />
      {editor.hasNodes([LinkNode]) && <LinkPlugin />}
      {CellSelection && <CellSelection />}
      <HistoryPlugin externalHistoryState={history} />
      {isUnread && <UnreadContentMessage />}
    </LexicalNestedComposer>
  );
};

interface ColumnEditorProps {
  parentEditor: LexicalEditor;
  lexicalTable: TableNode;
  colIndex: number;
  colCount: number;
  highlightedCoordinates: [number, number];
  setActiveCellWithBoundaries: (cell: [number, number] | null) => void;
  align: Mdast.AlignType;
}

const ColumnEditor: React.FC<ColumnEditorProps> = ({
  parentEditor,
  highlightedCoordinates,
  align,
  lexicalTable,
  colIndex,
  colCount,
  setActiveCellWithBoundaries,
}) => {
  const [editorRootElementRef] = useCellValues(editorRootElementRef$);

  const insertColumnAt = React.useCallback(
    (colIndex: number) => {
      updateTable(parentEditor, () => {
        lexicalTable.insertColumnAt(colIndex);
      });
      setActiveCellWithBoundaries([colIndex, 0]);
    },
    [parentEditor, lexicalTable, setActiveCellWithBoundaries],
  );

  const deleteColumnAt = React.useCallback(
    (colIndex: number) => {
      updateTable(parentEditor, () => {
        lexicalTable.deleteColumnAt(colIndex);
      });
    },
    [parentEditor, lexicalTable],
  );

  const setColumnAlign = React.useCallback(
    (colIndex: number, align: Mdast.AlignType) => {
      updateTable(parentEditor, () => {
        lexicalTable.setColumnAlign(colIndex, align);
      });
    },
    [parentEditor, lexicalTable],
  );

  const t = useTranslation();
  return (
    <RadixPopover.Root>
      <RadixPopover.PopoverTrigger
        className={styles['tableColumnEditorTrigger']}
        data-visible={highlightedCoordinates[0] === colIndex || undefined}
        title={t('table.columnMenu', 'Column menu')}
      >
        <GripHorizontal
          size={controlSizes.smallIcon}
          strokeWidth={controlSizes.stroke}
        />
      </RadixPopover.PopoverTrigger>
      <RadixPopover.Portal container={editorRootElementRef?.current}>
        <RadixPopover.PopoverContent
          className={classNames(styles['tableColumnEditorPopoverContent'])}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
          }}
          sideOffset={5}
          side="top"
        >
          <RadixToolbar.Root className={styles['tableColumnEditorToolbar']}>
            <RadixToolbar.ToggleGroup
              className={styles['toggleGroupRoot']}
              onValueChange={(value) => {
                setColumnAlign(colIndex, value as Mdast.AlignType);
              }}
              value={align ?? 'left'}
              type="single"
              aria-label={t('table.textAlignment', 'Text alignment')}
            >
              <RadixToolbar.ToggleItem
                asChild
                value="left"
                title={t('table.alignLeft', 'Align left')}
              >
                <IconButton
                  size="small"
                  aria-label={t('table.alignLeft', 'Align left')}
                >
                  <EditorIcon small as={AlignLeft} />
                </IconButton>
              </RadixToolbar.ToggleItem>
              <RadixToolbar.ToggleItem
                asChild
                value="center"
                title={t('table.alignCenter', 'Align center')}
              >
                <IconButton
                  size="small"
                  aria-label={t('table.alignCenter', 'Align center')}
                >
                  <EditorIcon small as={AlignCenter} />
                </IconButton>
              </RadixToolbar.ToggleItem>
              <RadixToolbar.ToggleItem
                asChild
                value="right"
                title={t('table.alignRight', 'Align right')}
              >
                <IconButton
                  size="small"
                  aria-label={t('table.alignRight', 'Align right')}
                >
                  <EditorIcon small as={AlignRight} />
                </IconButton>
              </RadixToolbar.ToggleItem>
            </RadixToolbar.ToggleGroup>
            <RadixToolbar.Separator />
            <RadixToolbar.Button
              asChild
              onClick={insertColumnAt.bind(null, colIndex)}
              title={t(
                'table.insertColumnLeft',
                'Insert a column to the left of this one',
              )}
            >
              <IconButton
                size="small"
                aria-label={t(
                  'table.insertColumnLeft',
                  'Insert a column to the left of this one',
                )}
              >
                <EditorIcon small as={BetweenVerticalStart} />
              </IconButton>
            </RadixToolbar.Button>
            <RadixToolbar.Button
              asChild
              onClick={insertColumnAt.bind(null, colIndex + 1)}
              title={t(
                'table.insertColumnRight',
                'Insert a column to the right of this one',
              )}
            >
              <IconButton
                size="small"
                aria-label={t(
                  'table.insertColumnRight',
                  'Insert a column to the right of this one',
                )}
              >
                <EditorIcon small as={BetweenVerticalEnd} />
              </IconButton>
            </RadixToolbar.Button>
            <RadixToolbar.Button
              asChild
              onClick={deleteColumnAt.bind(null, colIndex)}
              title={t('table.deleteColumn', 'Delete this column')}
              disabled={colCount <= 1}
            >
              <IconButton
                size="small"
                aria-label={t('table.deleteColumn', 'Delete this column')}
              >
                <EditorIcon small as={Trash2} />
              </IconButton>
            </RadixToolbar.Button>
          </RadixToolbar.Root>
          <RadixPopover.Arrow className={styles['popoverArrow']} />
        </RadixPopover.PopoverContent>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
};

interface RowEditorProps {
  parentEditor: LexicalEditor;
  lexicalTable: TableNode;
  rowIndex: number;
  rowCount: number;
  highlightedCoordinates: [number, number];
  setActiveCellWithBoundaries: (cell: [number, number] | null) => void;
}

const RowEditor: React.FC<RowEditorProps> = ({
  parentEditor,
  highlightedCoordinates,
  lexicalTable,
  rowIndex,
  rowCount,
  setActiveCellWithBoundaries,
}) => {
  const [editorRootElementRef] = useCellValues(editorRootElementRef$);

  const insertRowAt = React.useCallback(
    (rowIndex: number) => {
      updateTable(parentEditor, () => {
        lexicalTable.insertRowAt(rowIndex);
      });
      setActiveCellWithBoundaries([0, rowIndex]);
    },
    [parentEditor, lexicalTable, setActiveCellWithBoundaries],
  );

  const deleteRowAt = React.useCallback(
    (rowIndex: number) => {
      updateTable(parentEditor, () => {
        lexicalTable.deleteRowAt(rowIndex);
      });
    },
    [parentEditor, lexicalTable],
  );

  const t = useTranslation();
  return (
    <RadixPopover.Root>
      <RadixPopover.PopoverTrigger
        className={styles['tableColumnEditorTrigger']}
        data-visible={highlightedCoordinates[1] === rowIndex || undefined}
        title={t('table.rowMenu', 'Row menu')}
      >
        <GripVertical
          size={controlSizes.smallIcon}
          strokeWidth={controlSizes.stroke}
        />
      </RadixPopover.PopoverTrigger>
      <RadixPopover.Portal container={editorRootElementRef?.current}>
        <RadixPopover.PopoverContent
          className={classNames(styles['tableColumnEditorPopoverContent'])}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
          }}
          sideOffset={5}
          side="bottom"
        >
          <RadixToolbar.Root className={styles['tableColumnEditorToolbar']}>
            <RadixToolbar.Button
              asChild
              onClick={insertRowAt.bind(null, rowIndex)}
              title={t('table.insertRowAbove', 'Insert a row above this one')}
            >
              <IconButton
                size="small"
                aria-label={t(
                  'table.insertRowAbove',
                  'Insert a row above this one',
                )}
              >
                <EditorIcon small as={BetweenHorizontalStart} />
              </IconButton>
            </RadixToolbar.Button>
            <RadixToolbar.Button
              asChild
              onClick={insertRowAt.bind(null, rowIndex + 1)}
              title={t('table.insertRowBelow', 'Insert a row below this one')}
            >
              <IconButton
                size="small"
                aria-label={t(
                  'table.insertRowBelow',
                  'Insert a row below this one',
                )}
              >
                <EditorIcon small as={BetweenHorizontalEnd} />
              </IconButton>
            </RadixToolbar.Button>
            <RadixToolbar.Button
              asChild
              onClick={deleteRowAt.bind(null, rowIndex)}
              title={t('table.deleteRow', 'Delete this row')}
              disabled={rowCount <= 1}
            >
              <IconButton
                size="small"
                aria-label={t('table.deleteRow', 'Delete this row')}
              >
                <EditorIcon small as={Trash2} />
              </IconButton>
            </RadixToolbar.Button>
          </RadixToolbar.Root>
          <RadixPopover.Arrow className={styles['popoverArrow']} />
        </RadixPopover.PopoverContent>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
};

const TableHeader: React.FC<{
  onDelete: () => void;
  addColumn: (event: React.MouseEvent) => void;
  addRow: (event: React.MouseEvent) => void;
  parentEditor: LexicalEditor;
  lexicalTable: TableNode;
  contentWidth: ContentWidthEnum | undefined;
  onContentWidthSave: (contentWidth: ContentWidthEnum | undefined) => void;
}> = ({
  parentEditor,
  lexicalTable,
  contentWidth,
  onContentWidthSave,
  onDelete,
  addColumn,
  addRow,
}) => {
  const headerRef = useButtonKeys<HTMLDivElement>();
  const pane = React.useContext(BlockPropertiesContext);
  const target = pane?.selected === lexicalTable.getKey() ? pane.target : null;
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [currentStyle, setCurrentStyle] = useState('');
  const [currentHProperties, setCurrentHProperties] = useState<
    Record<string, any>
  >({});

  const openDialog = React.useCallback(() => {
    parentEditor.getEditorState().read(() => {
      const hp = (lexicalTable.getMdastNode().data?.hProperties ||
        {}) as Record<string, any>;
      setCurrentStyle((hp['style'] as string) || '');
      setCurrentHProperties(hp);
      setIsDialogOpen(true);
    });
  }, [lexicalTable, parentEditor]);

  const handleSetTableStyle = (newStyle: string) => {
    updateTable(parentEditor, () => {
      lexicalTable.setTableStyle(newStyle);
    });
  };

  const handleSetStripedRows = (
    enabled: boolean,
    oddColor: string,
    evenColor: string,
  ) => {
    updateTable(parentEditor, () => {
      lexicalTable.setStripedRows(enabled, oddColor, evenColor);
    });
  };

  const styleButton = (
    <ToolbarButton
      size="small"
      label="Edit Table Styles"
      Icon={Palette}
      onClick={openDialog}
    >
      Table style
    </ToolbarButton>
  );
  return (
    <>
      <Box
        ref={headerRef}
        className={styles['tableHeader']}
        sx={tableHeaderLayout}
      >
        <BlockHeader
          title="Table"
          after={{ parentEditor, lexicalNode: lexicalTable }}
          onDelete={onDelete}
          onOpen={openDialog}
          actions={!target && styleButton}
        />
      </Box>
      {target &&
        createPortal(
          <Stack alignItems="flex-start">
            {styleButton}
            <ToolbarButton
              size="small"
              label="Add row"
              Icon={Rows2}
              onClick={addRow}
            />
            <ToolbarButton
              size="small"
              label="Add column"
              Icon={Columns2}
              onClick={addColumn}
            />
          </Stack>,
          target,
        )}
      {isDialogOpen && (
        <TableStyleDialog
          isOpen={isDialogOpen}
          style={currentStyle}
          tableHProperties={currentHProperties}
          contentWidth={contentWidth}
          setTableStyle={handleSetTableStyle}
          setStripedRows={handleSetStripedRows}
          onContentWidthSave={onContentWidthSave}
          setIsStyleDialogOpen={setIsDialogOpen}
        />
      )}
    </>
  );
};
