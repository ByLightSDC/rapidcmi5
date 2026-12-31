import {
  DecoratorNode,
  DOMConversionMap,
  DOMConversionOutput,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  SerializedLexicalNode,
  Spread,
} from 'lexical';
import * as Mdast from 'mdast';
import React from 'react';
import { TableEditor } from './TableEditor';
//import { TableCell, TableRow } from 'mdast-util-gfm-table/lib'
import {
  changeColumn,
  changeRowSpans,
  hasSimpleHeading,
  tableGrid,
} from './tableGrid';
import { pasteTable } from './pasteTable';
import { noop } from '@mdxeditor/editor';

/**
 * A serialized representation of a {@link TableNode}.
 * @group Table
 */
export type SerializedTableNode = Spread<
  {
    mdastNode: Mdast.Table;
  },
  SerializedLexicalNode
>;

const EMPTY_CELL: Mdast.TableCell = {
  type: 'tableCell',
  children: [] as Mdast.PhrasingContent[],
};

type TextAlign = 'left' | 'center' | 'right';

const getTextAlign = (cell: Mdast.TableCell) =>
  cell.data?.hProperties?.['data-text-align'];

/** Returns a copy of the cell with this alignment, or without one. */
function withTextAlign(
  cell: Mdast.TableCell,
  align?: TextAlign,
): Mdast.TableCell {
  const hProperties = { ...cell.data?.hProperties };
  delete hProperties['data-text-align'];
  if (align) hProperties['data-text-align'] = align;
  return { ...cell, data: { ...cell.data, hProperties } };
}

function columns(rows: Mdast.TableRow[]) {
  const result: Mdast.TableCell[][] = [];
  for (const row of tableGrid(rows).positions) {
    for (const { cell, column } of row) (result[column] ??= []).push(cell);
  }
  return result;
}

/**
 * Returns the alignment of a column. The file holds it only as the alignment of
 * each cell, and a cell that is aligned to the left is an exception to it.
 */
function getColumnAlign(cells: Mdast.TableCell[] = []) {
  const [first, ...others] = cells
    .map(getTextAlign)
    .filter((align) => align !== 'left');
  return (first === 'center' || first === 'right') &&
    others.every((align) => align === first)
    ? first
    : undefined;
}

/**
 * Returns the alignments that the editor shows for whole columns. A column has
 * one only if all of its cells share it, because it would cover other ones.
 */
const getSharedAligns = (rows: Mdast.TableRow[]) =>
  columns(rows).map((cells): Mdast.AlignType => {
    const [first, ...others] = cells.map(getTextAlign);
    return (first === 'left' || first === 'center' || first === 'right') &&
      others.every((align) => align === first)
      ? first
      : null;
  });

type CoordinatesSubscription = (
  coords: [colIndex: number, rowIndex: number],
) => void;

function coordinatesEmitter() {
  let subscription: CoordinatesSubscription = noop;
  return {
    publish: (coords: [colIndex: number, rowIndex: number]) => {
      subscription(coords);
    },
    subscribe: (cb: CoordinatesSubscription) => {
      subscription = cb;
    },
  };
}

/**
 * A Lexical node that represents a markdown table.
 * Use {@link "$createTableNode"} to construct one.
 * @group Table
 */
export class TableNode extends DecoratorNode<JSX.Element> {
  /** @internal */
  __mdastNode: Mdast.Table;

  /** @internal */
  focusEmitter = coordinatesEmitter();

  /** @internal */
  static override getType(): string {
    return 'table';
  }

  /** @internal */
  static override clone(node: TableNode): TableNode {
    return new TableNode(structuredClone(node.__mdastNode), node.__key);
  }

  /** @internal */
  static override importJSON(serializedNode: SerializedTableNode): TableNode {
    return $createTableNode(serializedNode.mdastNode);
  }

  /** @internal */
  static override importDOM(): DOMConversionMap | null {
    return {
      table: () => {
        return {
          conversion: $convertTableElement,
          priority: 3,
        };
      },
    };
  }

  /** @internal */
  override exportJSON(): SerializedTableNode {
    return {
      mdastNode: structuredClone(this.__mdastNode),
      type: 'table',
      version: 1,
    };
  }

  /**
   * Returns the mdast node that this node is constructed from.
   */
  getMdastNode(): Mdast.Table {
    return this.__mdastNode;
  }

  /**
   * Returns the number of rows in the table.
   */
  getRowCount(): number {
    return this.__mdastNode.children.length;
  }

  /**
   * Returns the number of columns in the table.
   */
  getColCount(): number {
    return tableGrid(this.__mdastNode.children).width;
  }

  /**
   * Constructs a new {@link TableNode} with the specified MDAST table node as the object to edit.
   * See {@link https://github.com/micromark/micromark-extension-gfm-table | micromark/micromark-extension-gfm-table} for more information on the MDAST table node.
   */
  constructor(mdastNode?: Mdast.Table, key?: NodeKey) {
    super(key);
    this.__mdastNode = mdastNode ?? { type: 'table', children: [] };
  }

  /** @internal */
  override createDOM(): HTMLElement {
    return document.createElement('div');
  }

  /** @internal */
  override updateDOM(): false {
    return false;
  }

  updateCellBg(
    colIndex: number,
    rowIndex: number,
    cellBgColor: string | null,
  ): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    const row = table.children[rowIndex];
    const cells = row.children;
    const cell = cells[colIndex];
    const cellsClone = Array.from(cells);

    // clone the cell and update only the color in its data.hProperties.style
    const otherStyles = String(cell.data?.hProperties?.['style'] ?? '')
      .replace(/(^|;)\s*background-color\s*:[^;]*/gi, '')
      .replace(/^;/, '')
      .trim()
      .replace(/;$/, '');
    // The color comes last, because a `background` before it would reset it.
    const newStyle = [
      otherStyles,
      cellBgColor && `background-color: ${cellBgColor}`,
    ]
      .filter(Boolean)
      .join('; ');
    const cellClone = {
      ...cell,
      data: {
        ...cell.data,
        hProperties: {
          ...cell.data?.hProperties,
          style: newStyle,
        },
      },
    };

    // clean up if style is undefined
    if (!newStyle && cellClone.data?.hProperties) {
      delete (cellClone.data.hProperties as any).style;
    }

    const rowClone = { ...row, children: cellsClone };
    cellsClone[colIndex] = cellClone;
    table.children[rowIndex] = rowClone;
  }

  updateCellTextAlign(
    colIndex: number,
    rowIndex: number,
    align: TextAlign,
  ): void {
    this.alignCells(colIndex, align, rowIndex);
  }

  /** Aligns the cell of a column in one row or in every row. */
  private alignCells(
    colIndex: number,
    align: TextAlign | undefined,
    onlyRow?: number,
  ): void {
    const table = this.getWritable().__mdastNode;
    // Cells are on the left by default, so only a centred column needs it written.
    const { positions } = tableGrid(table.children);
    const logical =
      onlyRow === undefined ? colIndex : positions[onlyRow][colIndex].column;
    const isWritten =
      align !== 'left' ||
      getColumnAlign(columns(table.children)[logical]) === 'center';
    table.children = table.children.map((row, rowIndex) =>
      onlyRow !== undefined && onlyRow !== rowIndex
        ? row
        : {
            ...row,
            children: row.children.map((cell, index) =>
              (onlyRow === undefined
                ? positions[rowIndex][index].column
                : index) === colIndex
                ? withTextAlign(cell, isWritten ? align : undefined)
                : cell,
            ),
          },
    );
    table.align = getSharedAligns(table.children);
  }

  /**
   * Sets the content width override for the table.
   * Stored in data.hProperties.contentWidth.
   */
  setContentWidth(contentWidth: string | undefined): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    const data = table.data || {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hProperties = { ...(data.hProperties || {}) } as any;

    if (contentWidth) {
      hProperties['contentWidth'] = contentWidth;
    } else {
      delete hProperties['contentWidth'];
    }

    self.__mdastNode = {
      ...table,
      data: { ...data, hProperties },
    };
  }

  /**
   * Sets the full style string for the table.
   * Used by the TableStyleDialog to apply complex border styles.
   */
  setTableStyle(styleString: string): void {
    const self = this.getWritable();
    const table = self.__mdastNode;

    const data = table.data || {};
    const hProperties = data.hProperties || {};

    self.__mdastNode = {
      ...table,
      data: {
        ...data,
        hProperties: {
          ...hProperties,
          style: styleString,
        },
      },
    };
  }

  /**
   * Sets the striped row configuration for the table.
   * @param enabled - Whether alternating row colors are enabled
   * @param oddColor - Background color for odd data rows (1st, 3rd, ...)
   * @param evenColor - Background color for even data rows (2nd, 4th, ...)
   */
  setStripedRows(enabled: boolean, oddColor: string, evenColor: string): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    const data = table.data || {};
    const hProperties: any = { ...(data.hProperties || {}) };

    if (enabled) {
      hProperties['data-striped'] = 'true';
      hProperties['data-stripe-odd'] = oddColor;
      hProperties['data-stripe-even'] = evenColor;
    } else {
      delete hProperties['data-striped'];
      delete hProperties['data-stripe-odd'];
      delete hProperties['data-stripe-even'];
    }

    self.__mdastNode = {
      ...table,
      data: { ...data, hProperties },
    };
  }

  /** @internal */
  updateCellContents(
    colIndex: number,
    rowIndex: number,
    children: Mdast.PhrasingContent[],
  ): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    const row = table.children[rowIndex];
    const cells = row.children;
    const cell = cells[colIndex];
    const cellsClone = Array.from(cells);
    const cellClone = { ...cell, children };
    const rowClone = { ...row, children: cellsClone };
    cellsClone[colIndex] = cellClone;
    table.children[rowIndex] = rowClone;
  }

  insertColumnAt(colIndex: number): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    changeColumn(table, colIndex, true);
    table.align = getSharedAligns(table.children);
  }

  deleteColumnAt(colIndex: number): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    changeColumn(table, colIndex, false);
    table.align = getSharedAligns(table.children);
  }

  insertRowAt(y: number): number {
    const self = this.getWritable();
    const table = self.__mdastNode;
    const byColumn = columns(table.children);
    let end = table.children.length;
    while (table.children[end - 1]?.data?.section === 'tfoot') end--;
    y = Math.min(y, end);
    const section =
      table.children[y]?.data?.section === 'tfoot'
        ? 'tbody'
        : (table.children[y]?.data?.section ??
          (table.children[0]?.data?.section ? 'tbody' : undefined));
    const newRow: Mdast.TableRow = {
      data: section ? { section } : undefined,
      type: 'tableRow',
      children: Array.from({ length: this.getColCount() }, (_, colIndex) => {
        const cell = structuredClone(EMPTY_CELL);
        // A heading alone does not show how the author wants the rows below it.
        const align =
          table.children.length > 1
            ? getColumnAlign(byColumn[colIndex])
            : undefined;
        return align ? withTextAlign(cell, align) : cell;
      }),
    };
    // After reopening, the first row may carry the heading tags from our last save.
    if (y === 0 && hasSimpleHeading(table.children)) {
      const first = table.children[0];
      if (first.data?.section === 'thead') first.data.section = 'tbody';
      for (const cell of first.children) {
        if (cell.data?.tag === 'th') cell.data.tag = 'td';
      }
    }
    changeRowSpans(table, y, newRow);
    table.children.splice(y, 0, newRow);
    table.align = getSharedAligns(table.children);
    return y;
  }

  deleteRowAt(rowIndex: number): void {
    if (this.getRowCount() === 1) {
      this.selectNext();
      this.remove();
    } else {
      const table = this.getWritable().__mdastNode;
      changeRowSpans(table, rowIndex);
      table.children.splice(rowIndex, 1);
      table.align = getSharedAligns(table.children);
    }
  }

  addRowToBottom(): number {
    return this.insertRowAt(this.getRowCount());
  }

  addColumnToRight(): void {
    this.insertColumnAt(this.getColCount());
  }

  /** The column menu gives an empty value when its chosen button is pressed again. */
  setColumnAlign(colIndex: number, align: Mdast.AlignType | '') {
    this.alignCells(colIndex, align || undefined);
  }

  /** @internal */
  override decorate(parentEditor: LexicalEditor): JSX.Element {
    return (
      <TableEditor
        lexicalTable={this}
        mdastNode={this.__mdastNode}
        parentEditor={parentEditor}
      />
    );
  }

  /**
   * Focuses the table cell at the specified coordinates.
   * Pass `undefined` to remove the focus.
   */
  select(coords?: [colIndex: number, rowIndex: number]): void {
    this.focusEmitter.publish(coords ?? [0, 0]);
  }

  /** @internal */
  override isInline(): false {
    return false;
  }
}

/**
 * Retruns true if the given node is a {@link TableNode}.
 * @group Table
 */
export function $isTableNode(
  node: LexicalNode | null | undefined,
): node is TableNode {
  return node instanceof TableNode;
}

/**
 * Creates a {@link TableNode}. Use this instead of the constructor to follow the Lexical conventions.
 * @param mdastNode - The mdast node to create the {@link TableNode} from.
 * @group Table
 */
export function $createTableNode(mdastNode: Mdast.Table): TableNode {
  // Markdown aligns whole columns, but HTML and the player align each cell.
  const { positions } = tableGrid(mdastNode.children);
  const children = mdastNode.children.map((row, y) => ({
    ...row,
    children: row.children.map((cell, colIndex) => {
      const align = mdastNode.align?.[positions[y][colIndex].column];
      return (align === 'center' || align === 'right') && !getTextAlign(cell)
        ? withTextAlign(cell, align)
        : cell;
    }),
  }));
  return new TableNode({
    ...mdastNode,
    children,
    align: getSharedAligns(children),
  });
}

/**
 * Converts an HTML table element into a {@link TableNode}.
 * This function is used to transform a DOM table element into a format that can be used by Lexical.
 * It extracts the rows and cells from the table, converting them into MDAST-compatible nodes.
 *
 * @param element - The HTML table element to convert.
 * @returns A {@link DOMConversionOutput} containing the converted {@link TableNode}.
 * @group Table
 */
export function $convertTableElement(
  element: HTMLElement,
): DOMConversionOutput {
  const table = pasteTable(element);
  // Lexical would otherwise paste a caption as the entire table.
  return {
    node: table.children.length ? $createTableNode(table) : null,
    after: () => [],
  };
}
