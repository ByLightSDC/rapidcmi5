import type { Root } from 'mdast';
import type { Directives } from 'mdast-util-directive';
import type { Plugin } from 'unified';
import type { Position } from 'unist';
import { SKIP, visit } from 'unist-util-visit';
import { isPlainAttribute } from './authorAttributes';
import { escapeHtml } from './KeyboardPlugin';

declare module 'mdast' {
  interface HtmlData {
    /** The text of a tag that the player does not draw. */
    typed?: string;
  }
}

/** The names of the tags that customMarkdownParser draws. */
export const knownDirectives = new Set([
  'a',
  'animate',
  'audio',
  'button',
  'code',
  'col',
  'div',
  'fx',
  'img',
  'table',
]);

const isDirective = (node: { type: string }): node is Directives =>
  node.type === 'textDirective' ||
  node.type === 'leafDirective' ||
  node.type === 'containerDirective';

/** A known name alone, as in "the ratio b:a", has nothing to draw and is text too. */
const isDrawn = ({ name, children, attributes }: Directives) =>
  knownDirectives.has(name) &&
  (children.length > 0 || Object.keys(attributes ?? {}).length > 0);

/**
 * The source of a directive as its author typed it. The marks of a list or a quote
 * around it, which stand in front of each further line, are left out.
 */
const typedSource = (source: string, { start, end }: Position) =>
  source
    .slice(start.offset, end.offset)
    .split(/\r?\n/)
    .map((line, index) =>
      index > 0
        ? line.replace(new RegExp(`^[\\s>]{0,${start.column - 1}}`), '')
        : line,
    )
    .join('\n');

/**
 * A remark plugin to handle custom tags.
 * Tags such as :mytag will be converted into <mytag>.
 * In turn, those tags will be processed by the customMarkdownParser.
 * A colon in ordinary text, such as "host:port", also reads as a tag. A tag that the
 * parser does not draw is shown as the author typed it. It becomes escaped HTML, because
 * the plugins that come later only change text.
 * @returns
 */
export const customRemarkPlugin: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file);

  visit(tree, (node, index, parent) => {
    if (!isDirective(node)) return undefined;
    if (isDrawn(node)) {
      node.data = {
        ...node.data,
        hName: node.name,
        hProperties: Object.fromEntries(
          Object.entries(node.attributes ?? {}).filter(([name]) =>
            isPlainAttribute(name),
          ),
        ),
      };
      return undefined;
    }
    const { position } = node;
    if (!parent || index === undefined || !position) return undefined;
    const typed = typedSource(source, position);
    const value = escapeHtml(typed);
    parent.children[index] =
      node.type === 'textDirective'
        ? // Without a position, rehype-raw drops a text at the end of the HTML.
          { type: 'html', value, position, data: { typed } }
        : {
            type: 'paragraph',
            children: [
              {
                type: 'html',
                value: `<span style="white-space: pre-wrap">${value}</span>`,
              },
            ],
          };
    return [SKIP, index + 1];
  });
};
