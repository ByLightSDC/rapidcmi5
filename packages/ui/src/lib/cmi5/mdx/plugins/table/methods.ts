import { Signal, map } from '@mdxeditor/gurx';
import * as Mdast from 'mdast';
import { $createTableNode, TableNode } from './TableNode';
import { insertDecoratorNode$ } from '@mdxeditor/editor';
import type { TableRow, TableCell } from 'mdast';
import { visit } from 'unist-util-visit';

import type { Math } from 'mdast-util-math';
import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx';
import { normalizeTableCellChildren } from '../../util/mdastHelpers';
import {
  cellContentsFromBlocks,
  createCellLineBreak,
  isJsxElement,
} from './cellContents';

/** The class that the editor gives every table that it writes as HTML. */
export const tableClass = 'rc5-table';

declare module 'mdast' {
  interface TableData {
    caption?: TableCaption;
    flattened?: boolean;
  }
  interface TableRowData {
    section?: 'thead' | 'tbody' | 'tfoot';
    startsSection?: boolean;
  }
  interface TableCellData {
    tag?: 'th' | 'td';
    rowSpan?: number;
    colSpan?: number;
    scope?: string;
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
    if (child.type === 'paragraph') {
      rows.push(
        ...extractRows({
          ...tableNode,
          type: 'mdxJsxTextElement',
          children: child.children,
        }),
      );
      continue;
    }
    if (!isJsxElement(child)) continue;
    const section = child.name;
    if (section === 'tr') {
      rows.push({ type: 'tableRow', children: extractRowContent(child) });
    } else if (
      section === 'thead' ||
      section === 'tbody' ||
      section === 'tfoot'
    ) {
      extractRows(child).forEach((row, index) => {
        rows.push({
          ...row,
          data: {
            section,
            startsSection:
              index === 0 && rows.at(-1)?.data?.section === section,
          },
        });
      });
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

/** Returns the lines of a block that has a value but no content. */
const valueToLines = ({
  type,
  value,
}: Mdast.Code | Math): Mdast.PhrasingContent[] =>
  type === 'math'
    ? [
        {
          type: 'inlineMath',
          value,
          data: {
            hName: 'code',
            hProperties: { className: ['language-math', 'math-display'] },
          },
        },
      ]
    : value
        .split('\n')
        .flatMap((line, index) => [
          ...(index > 0 ? [createCellLineBreak()] : []),
          ...(line ? [{ type: 'inlineCode' as const, value: line }] : []),
        ]);

/** Turns each block of code or math into a paragraph, also inside other blocks. */
function valuesToParagraphs(caption: MdxJsxFlowElement) {
  const copy = structuredClone(caption);
  visit(copy, (node, index, parent) => {
    if (
      (node.type === 'code' || node.type === 'math') &&
      parent &&
      index !== undefined
    ) {
      parent.children[index] = {
        type: 'paragraph',
        children: valueToLines(node),
      };
    }
  });
  return copy.children;
}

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
            ? valuesToParagraphs(child)
            : [{ type: 'paragraph', children: child.children }],
        ),
      };
    }
  }
  return undefined;
}

/**
 * Splits the style of a cell into the alignment that applies and the rest. The
 * last alignment applies, unless an earlier one is important.
 */
function splitTextAlign(style: string) {
  let textAlign: string | undefined;
  let isImportant = false;
  const others = style.split(';').flatMap((declaration) => {
    const match = declaration.match(
      /(^|[\s/])text-align\s*:\s*([\w-]+)(\s*!\s*important)?/i,
    );
    if (!match) return [declaration];
    const [written, before, value, important] = match;
    const isSupported = /^(left|center|right)$/i.test(value);
    if (important || !isImportant) {
      isImportant = !!important;
      if (isSupported) textAlign = value.toLowerCase();
      // Another value, which stays in the style, overrules a left one.
      else if (textAlign === 'left') textAlign = undefined;
    }
    if (!isSupported) return [declaration];
    const rest = declaration.replace(written, before);
    return rest.trim() ? [rest] : [];
  });
  return {
    textAlign,
    style: others.join(';').replace(/^;\s*/, '').trim(),
  };
}

/** Return mdast table content from table row */
function extractRowContent(
  trNode: MdxJsxFlowElement | MdxJsxTextElement | Mdast.Paragraph,
): TableCell[] {
  const results: TableCell[] = [];

  for (const child of trNode.children) {
    // 1. <td> or <th>
    if (isMdxTag(child, 'td') || isMdxTag(child, 'th')) {
      const elt = child as MdxJsxFlowElement | MdxJsxTextElement;
      const data: Mdast.TableCellData = {
        tag: elt.name === 'th' ? 'th' : 'td',
      };
      for (const attr of elt.attributes) {
        if (attr.type !== 'mdxJsxAttribute' || typeof attr.value !== 'string')
          continue;
        const name = attr.name.toLowerCase();
        const value = attr.value.trim();
        if (name === 'style') {
          const { textAlign, style } = splitTextAlign(value);
          data.hProperties = {};
          if (style) data.hProperties['style'] = style;
          if (textAlign) data.hProperties['data-text-align'] = textAlign;
        } else if (
          name === 'scope' &&
          /^(row|col|rowgroup|colgroup)$/.test(value)
        ) {
          data.scope = value;
        } else if (/^\d+$/.test(value)) {
          if (name === 'rowspan') data.rowSpan = Math.min(65534, Number(value));
          if (name === 'colspan' && Number(value) > 0)
            data.colSpan = Math.min(1000, Number(value));
        }
      }

      results.push({
        type: 'tableCell',
        children: normalizeTableCellChildren(elt.children),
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
