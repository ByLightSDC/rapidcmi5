import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import * as Mdast from 'mdast';
import type { ElementContent } from 'hast';
import { directiveToMarkdown, type TextDirective } from 'mdast-util-directive';
import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { highlightMarkToMarkdown } from 'mdast-util-highlight-mark';
import { mathToMarkdown, type InlineMath } from 'mdast-util-math';
import type {
  MdxJsxAttribute,
  MdxJsxFlowElement,
  MdxJsxTextElement,
} from 'mdast-util-mdx';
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
    /** Whether the attributes of a media or a link are escaped for the writer of a slide. */
    isEscaped?: boolean;
  }
}

type JsxElement = MdxJsxFlowElement | MdxJsxTextElement;
type JsxAttribute = JsxElement['attributes'][number];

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

const isTablePart = (node: JsxElement) =>
  /^(table|caption|thead|tbody|tfoot|tr|th|td)$/.test(node.name ?? '');

const isMedia = (node: JsxElement) => /^(video|audio)$/.test(node.name ?? '');
const isMediaFile = (node: JsxElement) =>
  /^(source|track)$/.test(node.name ?? '');
const isMediaPart = (node: JsxElement) => isMedia(node) || isMediaFile(node);

const isEventAttribute = (attribute: JsxAttribute) =>
  attribute.type === 'mdxJsxAttribute' && /^on/i.test(attribute.name);

/** A media keeps its plain attributes, but no scripts and no expressions. */
const isMediaAttribute = (
  attribute: JsxAttribute,
): attribute is MdxJsxAttribute => {
  if (attribute.type !== 'mdxJsxAttribute' || isEventAttribute(attribute)) {
    return false;
  }
  const { name, value } = attribute;
  if (typeof value !== 'string') return value === null || value === undefined;
  return (
    !/^(src|poster|data-caption-src)$/i.test(name) ||
    isSlideAddress(value, 'media')
  );
};

/**
 * The attributes that an element keeps in a cell. The readers of a media know
 * its names in small letters, and a browser uses the first of two with one name.
 */
export const cellAttributes = (node: JsxElement): JsxAttribute[] => {
  if (isTablePart(node)) {
    return node.attributes.filter(
      (attr) =>
        attr.type === 'mdxJsxAttribute' &&
        typeof attr.value === 'string' &&
        /^(class|style|scope|rowspan|colspan|id|aria-label|data-[a-z-]+)$/.test(
          attr.name,
        ),
    );
  }
  if (node.name === 'img') {
    return node.attributes.filter((attribute) => !isEventAttribute(attribute));
  }
  if (!isMediaPart(node)) return node.attributes;
  const kept = new Map<string, JsxAttribute>();
  for (const attribute of node.attributes) {
    if (!isMediaAttribute(attribute)) continue;
    const name = attribute.name.toLowerCase();
    if (!kept.has(name)) kept.set(name, { ...attribute, name });
  }
  return [...kept.values()];
};

const hasFile = (node: JsxElement) =>
  cellAttributes(node).some(
    (attribute) =>
      attribute.type === 'mdxJsxAttribute' &&
      attribute.name === 'src' &&
      attribute.value,
  );

/** The content of a media, in which a line of its own can be a paragraph. */
const mediaContent = (node: JsxElement): Mdast.Nodes[] =>
  (node.children as Mdast.Nodes[]).flatMap((child) =>
    child.type === 'paragraph' ? child.children : [child],
  );

/** The editor and the player show no media without a file, only its words. */
const isPlayable = (node: JsxElement) =>
  isMedia(node) &&
  (hasFile(node) ||
    mediaContent(node).some(
      (child) =>
        isJsxElement(child) && child.name === 'source' && hasFile(child),
    ));

/** Whether a cell can hold the element, which for a file depends on its parent. */
export const isCellElement = (node: JsxElement, parent?: Mdast.Nodes) =>
  (!!node.name && cellElements.has(node.name)) ||
  (isTablePart(node) &&
    (node.name !== 'table' ||
      node.children.some(
        (child) => isJsxElement(child) && isTablePart(child),
      ))) ||
  isPlayable(node) ||
  (isMediaFile(node) &&
    hasFile(node) &&
    !!parent &&
    isJsxElement(parent) &&
    isPlayable(parent));

export const discardCellContents = (node: JsxElement) =>
  /^(script|style)$/i.test(node.name ?? '');

export const isCellBlock = (node: Mdast.RootContent) =>
  isJsxElement(node) &&
  /^(p|h[1-6]|pre|center|blockquote|figure|figcaption|ul|ol|li|dl|dt|dd|section|article|address)$/i.test(
    node.name ?? '',
  );

/** Wrappers can lose their appearance, but the cell must keep their contents. */
export function canReadCellElement(node: JsxElement, inMedia: boolean) {
  if (isMediaFile(node)) return inMedia;
  if (isMedia(node) || isCellElement(node)) return true;
  const name = node.name ?? '';
  if (
    discardCellContents(node) ||
    /^(hr|iframe|svg|canvas|object|embed|input|button|select|textarea|meter|progress|math)$/i.test(
      name,
    )
  )
    return false;
  return (
    !node.attributes.length ||
    isCellBlock(node) ||
    /^(div|font|big|tt|strike|label|picture|header|footer|main|nav|aside|nobr|acronym)$/i.test(
      name,
    )
  );
}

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
const elementToHast: Handler = (state, node: JsxElement, parent) => {
  if (discardCellContents(node)) return [];
  if (!node.name || !isCellElement(node, parent)) return state.all(node);
  // The writer leaves out a switch, such as loop, whose value is empty.
  const isSwitch = (value: unknown) => value === '' && isMediaPart(node);
  return {
    type: 'element',
    tagName: node.name,
    properties: Object.fromEntries(
      cellAttributes(node).flatMap((attribute) =>
        // An attribute without a value is null, and an expression is an object.
        attribute.type === 'mdxJsxAttribute' &&
        (attribute.value === null || typeof attribute.value !== 'object')
          ? [
              [
                attribute.name,
                isSwitch(attribute.value) ? true : (attribute.value ?? true),
              ],
            ]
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

const formulaClass = ['language-math', 'math-inline'];

/** A formula as it is read from Markdown, which a table writes as an element. */
const createFormula = (value: string): InlineMath => ({
  type: 'inlineMath',
  value,
  data: {
    hName: 'code',
    hProperties: { className: formulaClass },
    hChildren: [{ type: 'text', value }],
  },
});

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
    case 'html':
      return block.value.startsWith('<table') ? [[block]] : [];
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

/** Takes back what was escaped for the writer of a slide. A table has its own. */
const unescapeAttributes = <T extends Mdast.Nodes>(node: T): T => ({
  ...node,
  ...(isJsxElement(node) && {
    attributes: node.attributes.map((attribute) =>
      typeof attribute.value === 'string'
        ? {
            ...attribute,
            value: attribute.value.replace(/&amp;(?=#?\w+;)/g, '&'),
          }
        : attribute,
    ),
  }),
});

/** A media was escaped together with all that is in it. */
const unescapeContent = <T extends Mdast.Nodes>(node: T): T => ({
  ...unescapeAttributes(node),
  ...('children' in node && {
    children: (node.children as Mdast.Nodes[]).map(unescapeContent),
  }),
});

/**
 * Returns a media as an element, which the rules of a cell apply to. The editor
 * writes one without content as HTML and one with content as an escaped element.
 * A link is escaped as well, but what is in it was written on its own.
 */
function readWritten(node: Mdast.PhrasingContent): Mdast.PhrasingContent {
  if (isJsxElement(node) && node.data?.isEscaped) {
    const { data, ...element } = isMedia(node)
      ? unescapeContent(node)
      : unescapeAttributes(node);
    return element as Mdast.PhrasingContent;
  }
  if (node.type !== 'html' || !/^<(video|audio)\b/i.test(node.value)) {
    return node;
  }
  const { body } = new DOMParser().parseFromString(node.value, 'text/html');
  const [media] = Array.from(body.children);
  return {
    type: 'mdxJsxTextElement',
    name: media.localName,
    attributes: Array.from(media.attributes).map(({ name, value }) => ({
      type: 'mdxJsxAttribute',
      name,
      value,
    })),
    children: [],
  };
}

/** Finds the media that a cell shows, but not a media inside another one. */
const findMedia = (nodes: Mdast.PhrasingContent[]): JsxElement[] =>
  nodes.flatMap((node) => {
    if (isJsxElement(node) && isPlayable(node)) return [node];
    return 'children' in node
      ? findMedia(node.children as Mdast.PhrasingContent[])
      : [];
  });

/**
 * The media of a cell as the table holds them, by what the editor writes for each.
 * Media for which it writes the same stand in the order of the cell.
 */
export type StoredMedia = Map<string, Mdast.PhrasingContent[]>;

/**
 * Remembers how the table holds each media. The editor writes some attributes in
 * another way and leaves out others, also when the author changes nothing.
 * @param contents The children of the cell in the table
 * @param blocks The blocks exported from the cell editor before any change
 */
export function readStoredMedia(
  contents: Mdast.PhrasingContent[],
  blocks: Mdast.RootContent[],
): StoredMedia {
  const stored = findMedia(contents);
  const written = findMedia(cellContentsFromBlocks(blocks));
  // Without a media for each one, it is not known which of them belong together.
  if (stored.length !== written.length) return new Map();
  const storedMedia: StoredMedia = new Map();
  written.forEach((media, index) => {
    const key = JSON.stringify(media);
    const same = storedMedia.get(key) ?? [];
    storedMedia.set(key, [...same, stored[index] as Mdast.PhrasingContent]);
  });
  return storedMedia;
}

/**
 * Returns the cell children for the blocks exported from a cell editor.
 * A cell holds inline content only, so the blocks become lines.
 * @param blocks The blocks exported from the cell editor
 * @param storedMedia The media that stay as they are unless the author changes them
 */
export function cellContentsFromBlocks(
  blocks: Mdast.RootContent[],
  storedMedia?: StoredMedia,
): Mdast.PhrasingContent[] {
  const used = new Map<string, number>();
  return replaceNodes(joinLines(blocks.flatMap(getLines)), (node) => {
    // The editor exports its own line breaks as newlines inside the text.
    if (node.type === 'text' && node.value.includes('\n')) {
      return joinLines(
        node.value
          .split('\n')
          .map((value) => (value ? [{ type: 'text', value }] : [])),
      );
    }
    // The words in a media are not edited here, so they still hold break nodes.
    if (node.type === 'break') return [createCellLineBreak()];
    if (isEmptyFormat(node)) return [];
    // The editor exports a formula without what the table needs to write it.
    if (node.type === 'inlineMath' && !node.data) {
      return [createFormula(node.value)];
    }
    const content = readWritten(node);
    const key = JSON.stringify(content);
    const same = storedMedia?.get(key);
    if (!same) return [content];
    // A copy that the author adds is like the last one that the table holds.
    const index = Math.min(used.get(key) ?? 0, same.length - 1);
    used.set(key, index + 1);
    return [same[index]];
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
    if (!isJsxElement(node)) return [node];
    // A Markdown table is not cleaned when it is read. Without a file that a cell
    // can hold, the editor would show no media and lose its words.
    if (isMedia(node) && !isPlayable(node)) {
      return (node.children as Mdast.PhrasingContent[]).filter(
        (child) => !isJsxElement(child) || !isMediaFile(child),
      );
    }
    return isMediaPart(node)
      ? [
          {
            ...node,
            attributes: cellAttributes(node),
          } as Mdast.PhrasingContent,
        ]
      : elementToMarkdown(node);
  });
}
