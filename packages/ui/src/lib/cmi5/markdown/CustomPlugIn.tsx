import type { Element, Root as HtmlRoot, Text as HtmlText } from 'hast';
import type { Root } from 'mdast';
import type { Directives } from 'mdast-util-directive';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import { isPlainAttribute } from './authorAttributes';
import { escapeHtml } from './KeyboardPlugin';
import {
  type LineParent,
  protect,
  typedSource,
  unprotect,
  withTypedSources,
} from './typedSource';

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
 * A remark plugin to handle custom tags.
 * A tag that the customMarkdownParser draws, such as :fx[label], is converted into an
 * element with its name.
 * A colon in ordinary text, such as "host:port", also reads as a tag. A tag that the
 * parser does not draw is shown as the author typed it. It is protected from the plugins
 * after this one, and the typedTextPlugin puts its source back.
 * @returns
 */
export const customRemarkPlugin: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file);
  const lineParents: LineParent[] = [];

  visit(tree, (node, index, parent) => {
    if (node.type === 'blockquote' || node.type === 'listItem') {
      const { position } = node;
      if (position) lineParents.push({ ...node, position });
    }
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
    // Parents are visited first, so those that end behind the tag are around it.
    const around = lineParents.filter(
      ({ position: { end } }) =>
        (end.offset ?? 0) >= (position.end.offset ?? 0),
    );
    const word = protect(typedSource(source, { ...node, position }, around));
    if (node.type !== 'textDirective') {
      parent.children[index] = {
        type: 'paragraph',
        children: [{ type: 'text', value: word }],
      };
      return [SKIP, index + 1];
    }
    // The word joins the texts beside it, because later plugins read them as a whole.
    const before = parent.children[index - 1];
    const behind = parent.children[index + 1];
    const start = before?.type === 'text' ? index - 1 : index;
    const end = behind?.type === 'text' ? index + 1 : index;
    const value =
      (before?.type === 'text' ? before.value : '') +
      word +
      (behind?.type === 'text' ? behind.value : '');
    parent.children.splice(start, end - start + 1, { type: 'text', value });
    return [SKIP, start + 1];
  });
};

/** Whether HTML would draw the white space of a text in another way. */
const hasOwnSpaces = (text: string) => /\s{2}|[^\S ]/.test(text);

/** A rehype plugin that puts the sources back that the customRemarkPlugin protected. */
export const typedTextPlugin: Plugin<[], HtmlRoot> = () => (tree) => {
  let drawings = 0;
  visit(tree, (node, index, parent) => {
    // The HTML of a shortcut can hold a protected word too.
    if (node.type === 'raw') {
      // The HTML parser expects a template fragment that SVG and MathML never create.
      // Give the element a plain name until the attribute plugin removes it.
      node.value = withTypedSources(node.value, escapeHtml).replace(
        /<(\/?)((?:svg|math)(?![^<>]*\/>)|template)(?=[\t\n\f\r />])/gi,
        (tag, slash: string, name: string) => {
          if (name.toLowerCase() === 'template')
            return drawings > 0 ? `<${slash}rc5-template` : tag;
          drawings = Math.max(0, drawings + (slash ? -1 : 1));
          return tag;
        },
      );
    }
    if (node.type !== 'text' || !node.value.includes('\0')) return undefined;
    if (!parent || index === undefined) return undefined;
    // Every second part is a protected word.
    const parts = node.value
      .split('\0')
      .map((part, place) => (place % 2 ? unprotect(part) : part))
      .map((value, place): HtmlText | Element =>
        place % 2 && hasOwnSpaces(value)
          ? {
              type: 'element',
              tagName: 'span',
              properties: { style: 'white-space: pre-wrap' },
              children: [{ type: 'text', value }],
            }
          : { type: 'text', value },
      );
    parent.children.splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
};
