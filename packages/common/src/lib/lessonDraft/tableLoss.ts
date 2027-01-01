import type { Nodes, Parents, Table } from 'mdast';
import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx-jsx';
import { visit } from 'unist-util-visit';

export type Element = MdxJsxFlowElement | MdxJsxTextElement;
export const isElement = (node: Nodes): node is Element =>
  node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';

/** The parts of a table that can come more often when it gets rows or columns. */
export const tableParts = new Set(['thead', 'tbody', 'tr', 'th', 'td']);
/** What Markdown can write in a cell in its own way. */
const plainElements = new Set(['b', 'strong', 'i', 'em', 'code']);

/** Says what an attribute of a table or a cell does, if Markdown has no place for it. */
function lossesOf({ name: element, attributes }: Element): string[] {
  return attributes.flatMap((attribute) => {
    if (attribute.type !== 'mdxJsxAttribute') return ['a look of its own'];
    const { name } = attribute;
    const value = typeof attribute.value === 'string' ? attribute.value : '';
    if (element === 'table' && name === 'class' && value === 'rc5-table')
      return [];
    const rules =
      name === 'style'
        ? value.split(';').flatMap((rule) => rule.split(':')[0].trim() || [])
        : [name];
    return rules.map((rule) => {
      if (/^(?:col|row)span$/i.test(rule)) return 'merged cells';
      if (/align/i.test(rule)) return 'alignment';
      return /width/i.test(rule) ? 'widths' : 'a look of its own';
    });
  });
}

/** Names what a table in HTML has that a table in Markdown cannot have. */
function tableLosses(table: Element): string[] {
  const losses = lossesOf(table);
  let headRows = 0;
  const walk = (node: Nodes, section = '') => {
    if (isElement(node)) {
      const { name } = node;
      if (name === 'tr' && section === 'thead') headRows += 1;
      if (name === 'th' && section === 'tbody')
        losses.push('headings beside rows');
      if (name && tableParts.has(name)) losses.push(...lossesOf(node));
      else if (!name || !plainElements.has(name)) losses.push(`<${name}>`);
      if (name === 'thead' || name === 'tbody') section = name;
    }
    if ('children' in node)
      for (const child of node.children) walk(child, section);
  };
  for (const child of table.children) walk(child);
  if (!headRows) losses.push('no header row');
  if (headRows > 1) losses.push('more than one header row');
  return [...new Set(losses)];
}

/** The words of each cell. */
function cellsOf(table: Element | Table): Set<string> {
  const cells = new Set<string>();
  visit(table as Parents, (node) => {
    const isCell =
      node.type === 'tableCell' ||
      (isElement(node) && (node.name === 'td' || node.name === 'th'));
    if (!isCell) return;
    let words = '';
    visit(node, (part) => {
      if (part.type === 'text' || part.type === 'inlineCode')
        words += part.value;
    });
    if (words.trim()) cells.add(words.trim());
  });
  return cells;
}

/**
 * Says why a new table in Markdown cannot take the place of one in HTML.
 * @param earlier The tables in HTML that the slide had.
 * @param isGone Whether the slide no longer has this table.
 */
export function tableProblem(
  table: Table,
  earlier: Element[],
  isGone: (table: Element) => boolean,
): string | undefined {
  const cells = cellsOf(table);
  let source: Element | undefined;
  let most = 0;
  for (const candidate of earlier) {
    const shared = [...cellsOf(candidate)].filter((cell) => cells.has(cell));
    if (shared.length > most) {
      most = shared.length;
      source = candidate;
    }
  }
  const losses = source && isGone(source) ? tableLosses(source) : [];
  return losses.length
    ? `this table cannot be written in Markdown, because it has ${losses.join(', ')}. Keep its HTML, and change only the text in its cells or add rows like the ones it has`
    : undefined;
}
