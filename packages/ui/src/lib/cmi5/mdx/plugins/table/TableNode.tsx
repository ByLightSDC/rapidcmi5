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
import type { TableRow, TableCell } from 'mdast';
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

const getColumnCells = (rows: Mdast.TableRow[], colIndex: number) =>
  rows.flatMap(({ children }) => children[colIndex] ?? []);

/**
 * Returns the alignment of a column. The file holds it only as the alignment of
 * each cell, and a cell that is aligned to the left is an exception to it.
 */
function getColumnAlign(rows: Mdast.TableRow[], colIndex: number) {
  const [first, ...others] = getColumnCells(rows, colIndex)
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
  (rows[0]?.children ?? []).map((_, colIndex): Mdast.AlignType => {
    const [first, ...others] = getColumnCells(rows, colIndex).map(getTextAlign);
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
    return this.__mdastNode.children[0]?.children.length || 0;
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
    const isWritten =
      align !== 'left' || getColumnAlign(table.children, colIndex) === 'center';
    table.children = table.children.map((row, rowIndex) =>
      onlyRow !== undefined && onlyRow !== rowIndex
        ? row
        : {
            ...row,
            children: row.children.map((cell, index) =>
              index === colIndex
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
    for (let rowIndex = 0; rowIndex < table.children.length; rowIndex++) {
      const row = table.children[rowIndex];
      const cells = row.children;
      const cellsClone = Array.from(cells);
      const rowClone = { ...row, children: cellsClone };
      cellsClone.splice(colIndex, 0, structuredClone(EMPTY_CELL));
      table.children[rowIndex] = rowClone;
    }
    table.align = getSharedAligns(table.children);
  }

  deleteColumnAt(colIndex: number): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    for (let rowIndex = 0; rowIndex < table.children.length; rowIndex++) {
      const row = table.children[rowIndex];
      const cells = row.children;
      const cellsClone = Array.from(cells);
      const rowClone = { ...row, children: cellsClone };
      cellsClone.splice(colIndex, 1);
      table.children[rowIndex] = rowClone;
    }
    table.align = getSharedAligns(table.children);
  }

  insertRowAt(y: number): void {
    const self = this.getWritable();
    const table = self.__mdastNode;
    const newRow: Mdast.TableRow = {
      type: 'tableRow',
      children: Array.from({ length: this.getColCount() }, (_, colIndex) => {
        const cell = structuredClone(EMPTY_CELL);
        // A heading alone does not show how the author wants the rows below it.
        const align =
          table.children.length > 1
            ? getColumnAlign(table.children, colIndex)
            : undefined;
        return align ? withTextAlign(cell, align) : cell;
      }),
    };
    table.children.splice(y, 0, newRow);
    table.align = getSharedAligns(table.children);
  }

  deleteRowAt(rowIndex: number): void {
    if (this.getRowCount() === 1) {
      this.selectNext();
      this.remove();
    } else {
      const table = this.getWritable().__mdastNode;
      table.children.splice(rowIndex, 1);
      table.align = getSharedAligns(table.children);
    }
  }

  addRowToBottom(): void {
    this.insertRowAt(this.getRowCount());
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
  const children = mdastNode.children.map((row) => ({
    ...row,
    children: row.children.map((cell, colIndex) => {
      const align = mdastNode.align?.[colIndex];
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
  const rows = element.querySelectorAll('tr');
  // The editor cannot show a table without rows. Lexical would paste the caption
  // of the table in its place, so nothing of the table is passed on.
  if (rows.length === 0) return { node: null, after: () => [] };
  const children = Array.from(rows).map((row) => {
    return {
      type: 'tableRow',
      children: Array.from(row.querySelectorAll('td, th')).map((cell) => {
        // map DOM styles to mdast data
        const el = cell as HTMLElement;
        const style = el.getAttribute('style');
        const data = style ? { hProperties: { style } } : undefined;

        return {
          type: 'tableCell' as const,
          children: [
            {
              type: 'text' as const,
              value: cell.textContent ?? '',
            },
          ],
          data: data,
        } satisfies TableCell;
      }),
    } satisfies TableRow;
  });

  return {
    node: new TableNode({
      type: 'table',
      children,
    }),
  };
}
