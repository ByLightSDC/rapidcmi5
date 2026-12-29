import * as Mdast from 'mdast';
import type { ElementContent } from 'hast';
import { directiveToMarkdown, type TextDirective } from 'mdast-util-directive';
import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { highlightMarkToMarkdown } from 'mdast-util-highlight-mark';
import { mathToMarkdown } from 'mdast-util-math';
import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx';
import { mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import {
  defaultHandlers,
  type Handler,
  type Options,
} from 'mdast-util-to-hast';
import { toMarkdown } from 'mdast-util-to-markdown';

declare module 'mdast' {
  interface Data {
    /** Whether a link was read from a table cell. */
    isInCell?: boolean;
  }
}

type JsxElement = MdxJsxFlowElement | MdxJsxTextElement;

/** Tells whether a link was read from a table cell. */
export const isLinkInCell = (link: JsxElement) => !!link.data?.isInCell;

export const isJsxElement = (node: { type: string }): node is JsxElement =>
  node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';

/**
 * The HTML elements a cell can hold. A cell is one line of inline content, so
 * block, embedded, interactive and custom elements are not among them.
 */
const cellElements = new Set(
  (
    'a abbr b bdi bdo br cite code data del dfn em i img ins kbd mark q s ' +
    'samp small span strong sub sup time u var wbr'
  ).split(' '),
);

export const isCellElement = (node: JsxElement) =>
  !!node.name && cellElements.has(node.name);

export const discardCellContents = (node: JsxElement) =>
  /^(script|style)$/i.test(node.name ?? '');

const directiveMarkdown = (node: TextDirective | Mdast.Paragraph) =>
  toMarkdown(node, {
    extensions: [
      directiveToMarkdown({ preferUnquoted: true }),
      gfmFootnoteToMarkdown(),
      gfmStrikethroughToMarkdown(),
      highlightMarkToMarkdown,
      mathToMarkdown(),
      mdxJsxToMarkdown(),
    ],
  }).trimEnd();

/** The directive visitor would otherwise show only the name of an unknown directive. */
const directiveText = (node: TextDirective): Mdast.Text => ({
  type: 'text',
  value: directiveMarkdown(node),
});

/** The editor and the player show text effects and inline animations. */
const isEffect = (node: TextDirective) =>
  node.name === 'fx' || node.name === 'anim';

/** Keep inline elements and unwrap other elements without exposing their attributes. */
const elementToHast: Handler = (state, node: JsxElement) => {
  if (discardCellContents(node)) return [];
  if (!node.name || !isCellElement(node)) return state.all(node);
  return {
    type: 'element',
    tagName: node.name,
    properties: Object.fromEntries(
      node.attributes.flatMap((attribute) =>
        // An attribute without a value is null, and an expression is an object.
        attribute.type === 'mdxJsxAttribute' &&
        (attribute.value === null || typeof attribute.value !== 'object')
          ? [[attribute.name, attribute.value ?? true]]
          : [],
      ),
    ),
    children: state.all(node),
  };
};

/**
 * The editor parses Markdown even inside HTML cells and code tags. Only the
 * generated references are raw so the HTML writer still escapes user text.
 */
function cellText(value: string): ElementContent[] {
  return value
    .split(/([*_~=$[\]\\`]|:(?!\s))/g)
    .map((part, index) =>
      index % 2 === 0
        ? { type: 'text', value: part }
        : { type: 'raw', value: `&#${part.charCodeAt(0)};` },
    );
}

/** Escapes the text of code or a formula, which would be read as Markdown. */
const escapeText = (node: ElementContent): ElementContent[] => {
  if (node.type === 'text') return cellText(node.value);
  return node.type === 'element'
    ? [{ ...node, children: node.children.flatMap(escapeText) }]
    : [node];
};

const cellHandlers: Record<string, Handler> = {
  paragraph: (state, node: Mdast.Paragraph) => state.all(node),
  text: (_, node: Mdast.Text) => cellText(node.value),
  inlineCode: (state, node: Mdast.InlineCode) =>
    escapeText(defaultHandlers.inlineCode(state, node)),
  textDirective: (state, node: TextDirective, parent) =>
    isEffect(node)
      ? // Special characters of the label are only escaped inside a paragraph.
        {
          type: 'raw',
          value: directiveMarkdown({ type: 'paragraph', children: [node] }),
        }
      : state.one(directiveText(node), parent),
  mdxJsxFlowElement: elementToHast,
  mdxJsxTextElement: elementToHast,
  highlight: (state, node) => ({
    type: 'element',
    tagName: 'mark',
    properties: {},
    children: state.all(node),
  }),
};

/** The options for writing the content of a cell as HTML. */
export const cellToHastOptions: Options = {
  allowDangerousHtml: true,
  handlers: cellHandlers,
  unknownHandler: (state, node: Mdast.Nodes) =>
    'value' in node
      ? // A formula has no handler of its own, and its value is not escaped yet.
        escapeText(state.applyData(node, { type: 'text', value: node.value }))
      : state.all(node),
};

/**
 * Creates the line break stored in a table cell.
 *
 * It is raw HTML because the table is exported as HTML. A `break` node would be
 * written as an unclosed `<br>` followed by a newline, and the MDX parser then
 * fails to read the whole document back.
 */
export const createCellLineBreak = (): Mdast.Html => ({
  type: 'html',
  value: '<br />',
});

const isCellLineBreak = (node: Mdast.PhrasingContent) =>
  isJsxElement(node)
    ? node.name === 'br'
    : node.type === 'html' && /^<br\s*\/?>$/i.test(node.value);

/** Puts a line break between the lines. */
const joinLines = (lines: Mdast.PhrasingContent[][]) =>
  lines.flatMap((line, index) =>
    index > 0 ? [createCellLineBreak(), ...line] : line,
  );

/** Applies the function to every node, starting with the innermost ones. */
function replaceNodes(
  nodes: Mdast.PhrasingContent[],
  replace: (node: Mdast.PhrasingContent) => Mdast.PhrasingContent[],
): Mdast.PhrasingContent[] {
  return nodes.flatMap((node) =>
    replace(
      'children' in node
        ? ({
            ...node,
            children: replaceNodes(node.children, replace),
          } as Mdast.PhrasingContent)
        : node,
    ),
  );
}

/** Returns one entry for each line of text in the block. */
function getLines(block: Mdast.RootContent): Mdast.PhrasingContent[][] {
  switch (block.type) {
    case 'list':
    case 'listItem':
    case 'blockquote':
      return (block.children as Mdast.RootContent[]).flatMap(getLines);
    default:
      return 'children' in block
        ? [block.children as Mdast.PhrasingContent[]]
        : [];
  }
}

/**
 * The export moves a space out of bold and italic text. If the text was only a
 * space, a node with nothing but an empty text is left behind.
 */
const isEmptyFormat = (node: Mdast.PhrasingContent) =>
  (node.type === 'strong' || node.type === 'emphasis') &&
  node.children.every((child) => child.type === 'text' && !child.value);

/**
 * Returns the cell children for the blocks exported from a cell editor.
 * A cell holds inline content only, so the blocks become lines.
 */
export function cellContentsFromBlocks(
  blocks: Mdast.RootContent[],
): Mdast.PhrasingContent[] {
  return replaceNodes(joinLines(blocks.flatMap(getLines)), (node) => {
    // The editor exports its own line breaks as newlines inside the text.
    if (node.type === 'text' && node.value.includes('\n')) {
      return joinLines(
        node.value
          .split('\n')
          .map((value) => (value ? [{ type: 'text', value }] : [])),
      );
    }
    return isEmptyFormat(node) ? [] : [node];
  });
}

/** The HTML that the exporter writes for the formatting nodes of Markdown. */
const markdownTypes: Record<string, string> = {
  strong: 'strong',
  em: 'emphasis',
  del: 'delete',
  mark: 'highlight',
};

/** Returns the Markdown form of an element, or the element if it has none. */
function elementToMarkdown(node: JsxElement): Mdast.PhrasingContent[] {
  const { name, attributes } = node;
  const children = node.children as Mdast.PhrasingContent[];
  if (name === 'a') {
    const getValue = (key: string) => {
      const value = attributes.find(
        (attribute) =>
          attribute.type === 'mdxJsxAttribute' && attribute.name === key,
      )?.value;
      return typeof value === 'string' ? value : undefined;
    };
    const url = getValue('href');
    if (url === undefined) return children;
    // A Markdown link has no room for other attributes, so the element stays.
    // The mark tells the image plugin, which reads it, to add no target.
    return attributes.some(
      (attribute) =>
        attribute.type === 'mdxJsxAttribute' &&
        !['href', 'title'].includes(attribute.name.toLowerCase()),
    )
      ? [
          {
            ...node,
            type: 'mdxJsxTextElement',
            children,
            data: { ...node.data, isInCell: true },
          } as Mdast.PhrasingContent,
        ]
      : [{ type: 'link', url, title: getValue('title'), children }];
  }
  return name && name in markdownTypes && attributes.length === 0
    ? [{ type: markdownTypes[name], children } as Mdast.PhrasingContent]
    : [node as Mdast.PhrasingContent];
}

/** Returns the cell children in the form the cell editor can import. */
export function cellContentsForEditor(
  contents: Mdast.PhrasingContent[],
): Mdast.PhrasingContent[] {
  return replaceNodes(contents, (node) => {
    if (node.type === 'textDirective') {
      return isEffect(node) ? [node] : [directiveText(node)];
    }
    if (isCellLineBreak(node)) {
      return [{ type: 'break' }];
    }
    return isJsxElement(node) ? elementToMarkdown(node) : [node];
  });
}
