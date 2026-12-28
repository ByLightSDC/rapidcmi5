import { Signal, map } from '@mdxeditor/gurx';
import * as Mdast from 'mdast';
import { $createTableNode, TableNode } from './TableNode';
import { insertDecoratorNode$ } from '@mdxeditor/editor';
import type { TableRow, TableCell } from 'mdast';

import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx';
import { normalizeTableCellChildren } from '../../util/mdastHelpers';
import {
  cellContentsFromBlocks,
  createCellLineBreak,
  isJsxElement,
} from './cellContents';

declare module 'mdast' {
  interface TableData {
    caption?: TableCaption;
  }
}

/** The caption of a table, which holds the same content as a cell. */
export interface TableCaption {
  style?: string;
  children: Mdast.PhrasingContent[];
}

/**
 * Puts text on one line. A table is one line of the slide, and the start of a
 * second line could be read as Markdown or end the block around the table.
 */
export const joinLines = (text: string) => text.replace(/[\r\n]+[ \t]*/g, ' ');

function isMdxTag(node: any, tagName: string): boolean {
  return (
    (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') &&
    node.name === tagName
  );
}

function seedTable(rows = 1, columns = 1): Mdast.Table {
  const table: Mdast.Table = {
    type: 'table',
    children: [],
  };

  for (let i = 0; i < rows; i++) {
    const tableRow: Mdast.TableRow = {
      type: 'tableRow',
      children: [],
    };

    for (let j = 0; j < columns; j++) {
      const cell: Mdast.TableCell = {
        type: 'tableCell',
        children: [],
      };
      tableRow.children.push(cell);
    }

    table.children.push(tableRow);
  }

  return table;
}

/**
 * A signal that will insert a table with the published amount of rows and columns into the active editor.
 * @group Table
 */
export const insertTable$ = Signal<{
  rows?: number;
  columns?: number;
}>((r) => {
  r.link(
    r.pipe(
      insertTable$,
      map(({ rows, columns }) => {
        return () => $createTableNode(seedTable(rows, columns));
      }),
    ),
    insertDecoratorNode$,
  );
});

/**
 * Return mdast table rows from html element (MdxJsx).
 * Accept both Flow (Block) and Text (Inline) elements.
 */
export function extractRows(
  tableNode: MdxJsxFlowElement | MdxJsxTextElement,
): TableRow[] {
  const rows: TableRow[] = [];

  for (const child of tableNode.children) {
    // direct TR child
    if (isMdxTag(child, 'tr')) {
      rows.push({
        type: 'tableRow',
        children: extractRowContent(child as MdxJsxFlowElement) as TableCell[],
      });
    }
    // sections (thead, tbody, tfoot): Unwrap them to find their TRs
    else if (
      isMdxTag(child, 'thead') ||
      isMdxTag(child, 'tbody') ||
      isMdxTag(child, 'tfoot')
    ) {
      const nestedRows = extractRows(child as MdxJsxFlowElement);
      rows.push(...nestedRows);
    }
  }

  return rows;
}

/** A cell holds one line of content, so a line break separates the blocks. */
const blocksToLines = (blocks: MdxJsxFlowElement['children']) =>
  blocks.flatMap((block, index) => {
    const content: Mdast.Paragraph | MdxJsxFlowElement =
      block.type === 'paragraph' || block.type === 'mdxJsxFlowElement'
        ? block
        : { type: 'paragraph', children: cellContentsFromBlocks([block]) };
    const line = normalizeTableCellChildren([content]);
    return index > 0 ? [createCellLineBreak(), ...line] : line;
  });

type TableChild = (MdxJsxFlowElement | MdxJsxTextElement)['children'][number];

/** Returns the caption, which is in a paragraph if it has a line of its own. */
export function extractCaption(
  children: TableChild[],
): TableCaption | undefined {
  for (const child of children) {
    if (child.type === 'paragraph') {
      const caption = extractCaption(child.children);
      if (caption) return caption;
    }
    if (isJsxElement(child) && child.name === 'caption') {
      const style = child.attributes.find(
        (attribute) =>
          attribute.type === 'mdxJsxAttribute' && attribute.name === 'style',
      )?.value;
      return {
        style: typeof style === 'string' ? style : undefined,
        children: blocksToLines(
          child.type === 'mdxJsxFlowElement'
            ? child.children
            : [{ type: 'paragraph', children: child.children }],
        ),
      };
    }
  }
  return undefined;
}

/** Return mdast table content from table row */
function extractRowContent(
  trNode: MdxJsxFlowElement | Mdast.Paragraph,
): TableCell[] {
  const results: TableCell[] = [];

  for (const child of trNode.children) {
    // 1. <td> or <th>
    if (isMdxTag(child, 'td') || isMdxTag(child, 'th')) {
      const elt = child as MdxJsxFlowElement | MdxJsxTextElement;
      let data = undefined;

      if (elt.attributes) {
        const styleAttr = elt.attributes.find(
          (a) => a.type === 'mdxJsxAttribute' && a.name === 'style',
        );

        if (styleAttr && typeof styleAttr.value === 'string') {
          const styleStr = styleAttr.value;
          const textAlignMatch = styleStr.match(
            /text-align:\s*(left|center|right)/i,
          );
          const textAlign = textAlignMatch ? textAlignMatch[1] : undefined;
          // Strip text-align from the style string — it lives in data-text-align
          const strippedStyle = styleStr
            .replace(/;?\s*text-align:\s*(left|center|right)\s*/i, '')
            .replace(/^;\s*/, '')
            .trim();
          const hProperties: Record<string, string> = {};
          if (strippedStyle) hProperties['style'] = strippedStyle;
          // A later alignment in the same style overrules a left one.
          if (
            textAlign &&
            (textAlign !== 'left' || !/text-align:/i.test(strippedStyle))
          )
            hProperties['data-text-align'] = textAlign;
          data = { hProperties };
        }
      }

      results.push({
        type: 'tableCell',
        // cast to any to bypass strict type check
        children: normalizeTableCellChildren(elt.children as any),
        data: data,
      });
      continue;
    }

    // 2. <tr> nested INSIDE a paragraph (rare edge case)
    if (isMdxTag(child, 'tr')) {
      const nestedCells = extractRowContent(child as MdxJsxFlowElement);
      results.push(...nestedCells);
      continue;
    }

    // 3. Paragraph -> recursive search inside it
    if (child.type === 'paragraph') {
      const nested = extractRowContent(child);
      results.push(...nested);
      continue;
    }
  }

  return results;
}
