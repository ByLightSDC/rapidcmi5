import type * as Mdast from 'mdast';
import { toHtml } from 'hast-util-to-html';
import { mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import { toHast } from 'mdast-util-to-hast';
import type { Handle, Options } from 'mdast-util-to-markdown';
import { cellToHastOptions, isJsxElement } from './cellContents';

/** The Markdown writer escapes the quotes around the value itself. */
const escapeAttribute = (value: string) =>
  value.replace(/[&'`]/g, (sign) => `&#x${sign.charCodeAt(0).toString(16)};`);

const textToHtml = (node: Mdast.Text): Mdast.Html => ({
  type: 'html',
  value: toHtml(toHast(node, cellToHastOptions), { allowDangerousHtml: true }),
});

/**
 * Text next to Markdown formatting depends on how that is written, and a line of
 * text could start a new block, so the Markdown writer keeps both.
 */
const isTextOfCell = (node: Mdast.Nodes) =>
  node.type === 'text'
    ? !node.value.includes('\n')
    : node.type === 'textDirective' || isJsxElement(node);

/**
 * Returns a copy of a table, or of a part of it, that is written with the same
 * references as the table exporter uses. Everything that was read stays in it.
 */
function toTableSpelling<Node extends Mdast.Nodes>(node: Node): Node {
  if (!isJsxElement(node)) return node;
  const copy = {
    ...node,
    attributes: node.attributes.map((attribute) =>
      attribute.type === 'mdxJsxAttribute' &&
      typeof attribute.value === 'string'
        ? { ...attribute, value: escapeAttribute(attribute.value) }
        : attribute,
    ),
  };
  if (/^t[dh]$/.test(node.name ?? '') && node.children.length === 0) {
    // An element without content would be written as `<td />`.
    return {
      ...copy,
      type: 'mdxJsxTextElement',
      children: [{ type: 'html', value: '' }],
    };
  }
  const isText = node.children.every(isTextOfCell);
  return {
    ...copy,
    children: node.children.map((child) =>
      isText && child.type === 'text'
        ? textToHtml(child)
        : toTableSpelling(child),
    ),
  };
}

/**
 * Writes HTML elements to Markdown. A block keeps the elements of its table until
 * the author changes them, and the plain Markdown writer would spell a table that
 * was only shown in another way than the table exporter does.
 */
export function elementsToMarkdown(): Options {
  const options = mdxJsxToMarkdown();
  const withTables = (write: Handle | undefined): Handle | undefined =>
    write &&
    Object.assign<Handle, object>(
      (node, parent, state, info) =>
        write(
          node.name === 'table' ? toTableSpelling(node) : node,
          parent,
          state,
          info,
        ),
      // The writer of the text before an element looks only at its first sign.
      { peek: () => '<' },
    );
  return {
    ...options,
    handlers: {
      mdxJsxFlowElement: withTables(options.handlers?.mdxJsxFlowElement),
      mdxJsxTextElement: withTables(options.handlers?.mdxJsxTextElement),
    },
  };
}
