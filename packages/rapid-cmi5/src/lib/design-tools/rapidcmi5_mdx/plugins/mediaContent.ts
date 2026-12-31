import * as Mdast from 'mdast';
import {
  $isParagraphNode,
  $isRootNode,
  LexicalNode,
  RootNode as LexicalRootNode,
} from 'lexical';
import { LexicalExportVisitor } from '@mdxeditor/editor';
import { $isListItemNode } from '@lexical/list';
import {
  MdxJsxAttribute,
  MdxJsxExpressionAttribute,
  MdxJsxFlowElement,
  MdxJsxTextElement,
} from 'mdast-util-mdx-jsx';

export type MediaElement = MdxJsxTextElement | MdxJsxFlowElement;
type Attributes = (MdxJsxAttribute | MdxJsxExpressionAttribute)[];

/** What an author wrote between the tags of a video or an audio. */
export type MediaContent = Pick<MediaElement, 'type' | 'children'>;

const isElement = (node: Mdast.Nodes): node is MediaElement =>
  node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement';

export function getAttributeValue(node: MediaElement, attributeName: string) {
  const attribute = node.attributes.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === attributeName,
  );
  if (!attribute) {
    return undefined;
  }
  return attribute.value as string | undefined;
}

/**
 * Changes one attribute and leaves the others as they are. The new value takes
 * the place of the old one, and an empty value removes the attribute.
 */
export function withAttribute(
  attributes: Attributes | undefined,
  name: string,
  value: string,
): Attributes {
  const rest = attributes ?? [];
  const isNamed = (a: Attributes[number]) =>
    a.type === 'mdxJsxAttribute' && a.name === name;
  if (value === getTextAttribute(rest, name)) {
    return rest;
  }
  const attribute: MdxJsxAttribute = { type: 'mdxJsxAttribute', name, value };
  if (value && !rest.some(isNamed)) {
    return [...rest, attribute];
  }
  return rest.flatMap((a) => (!isNamed(a) ? [a] : value ? [attribute] : []));
}

/** Reads an attribute as text, which is empty for one that has no text. */
export function getTextAttribute(
  attributes: Attributes | undefined,
  name: string,
) {
  const value = attributes?.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === name,
  )?.value;
  return typeof value === 'string' ? value : '';
}

/** Gives the text for a field that holds a number of pixels. */
export const getPixels = (size: number | string | undefined) =>
  typeof size === 'number' && size > 0 ? String(size) : '';

/**
 * Gives a size that a field for pixels cannot hold, such as a percentage. A form
 * shows it as a hint and keeps it until a number is entered.
 */
export const getSizeHint = (size: number | string | undefined) =>
  typeof size === 'string' && size !== 'inherit' ? size : undefined;

/** The editor keeps no event attributes, whatever the case of their letters. */
const isEventAttribute = (attribute: Attributes[number]) =>
  attribute.type === 'mdxJsxAttribute' && /^on/i.test(attribute.name);

/** Leaves out the named attributes, which the caller keeps in another place. */
export const otherAttributes = (node: MediaElement, names: string[]) =>
  node.attributes.filter(
    (a): a is MdxJsxAttribute =>
      a.type === 'mdxJsxAttribute' &&
      !names.includes(a.name) &&
      !isEventAttribute(a),
  );

const isSource = (element: MediaElement) => element.name === 'source';

/**
 * Tells a caption track from chapters, metadata and other timed text. A track
 * without a kind holds subtitles, and one with an unknown kind holds metadata.
 */
const isCaptionTrack = (element: MediaElement) => {
  const kind = getAttributeValue(element, 'kind');
  return (
    element.name === 'track' &&
    (kind === undefined ||
      ['captions', 'subtitles'].includes(String(kind).toLowerCase()))
  );
};

/**
 * Finds the first nested element that is accepted and has a src attribute.
 * Such an element can sit inside a paragraph when it shares a line with text.
 * A src written as a JSX expression has an object as its value and is skipped.
 */
function getNestedSrc(
  nodes: Mdast.Nodes[],
  accepts: (element: MediaElement) => boolean,
): string | undefined {
  for (const node of nodes) {
    if (!('children' in node)) {
      continue;
    }
    const src =
      isElement(node) && accepts(node)
        ? getAttributeValue(node, 'src')
        : getNestedSrc(node.children, accepts);
    if (typeof src === 'string' && src) {
      return src;
    }
  }
  return undefined;
}

export const getSourceSrc = (content?: MediaContent) =>
  getNestedSrc(content?.children ?? [], isSource);

export const getCaptionTrackSrc = (content?: MediaContent) =>
  getNestedSrc(content?.children ?? [], isCaptionTrack);

/** Changes or removes nested elements. A paragraph left empty goes as well. */
function mapElements(
  nodes: Mdast.Nodes[],
  change: (element: MediaElement) => MediaElement | null,
): Mdast.Nodes[] {
  return nodes.flatMap((node) => {
    const changed = isElement(node) ? change(node) : node;
    if (!changed) return [];
    if (changed !== node || !('children' in changed)) return [changed];
    const children = mapElements(changed.children, change);
    return node.type === 'paragraph' && !children.length
      ? []
      : [{ ...changed, children } as Mdast.Nodes];
  });
}

function changeContent(
  content: MediaContent | undefined,
  change: (element: MediaElement) => MediaElement | null,
): MediaContent | undefined {
  if (!content) return undefined;
  const children = mapElements(content.children, change);
  return children.some((node) => node.type !== 'text' || node.value.trim())
    ? ({ ...content, children } as MediaContent)
    : undefined;
}

/** Removes the files of a media whose author has chosen another file. */
export const withoutSources = (content?: MediaContent) =>
  changeContent(content, (element) => (isSource(element) ? null : element));

/** Points the caption track to another file, or removes it with its file. */
export const withCaptionTrack = (
  content: MediaContent | undefined,
  from: string,
  to: string | undefined,
) =>
  changeContent(content, (element) => {
    if (
      !isCaptionTrack(element) ||
      getAttributeValue(element, 'src') !== from
    ) {
      return element;
    }
    if (!to) return null;
    const attributes = element.attributes.map((attribute) =>
      attribute.type === 'mdxJsxAttribute' && attribute.name === 'src'
        ? { ...attribute, value: to }
        : attribute,
    );
    return { ...element, attributes };
  });

/**
 * Copies content without its place in the file, its parsed expressions and its
 * event attributes.
 */
function copyNode<T extends Mdast.Nodes>(node: T): T {
  const copy = { ...node };
  delete copy.position;
  delete copy.data;
  if (isElement(copy)) {
    copy.attributes = copy.attributes.filter((a) => !isEventAttribute(a));
  }
  return 'children' in copy
    ? { ...copy, children: copy.children.map(copyNode) }
    : copy;
}

export const readMediaContent = (
  element: MediaElement,
): MediaContent | undefined =>
  element.children.length
    ? ({
        type: element.type,
        children: element.children.map(copyNode),
      } as MediaContent)
    : undefined;

/**
 * Writes an ampersand so that it is read back as one. The writer of elements
 * leaves it as it is, and with the letters after it it could be an entity.
 */
export const escapeAttributes = (attributes: Attributes): Attributes =>
  attributes.map((attribute) =>
    typeof attribute.value === 'string' && attribute.type === 'mdxJsxAttribute'
      ? {
          ...attribute,
          value: attribute.value.replace(/&(?=#?\w+;)/g, '&amp;'),
        }
      : { ...attribute },
  );

/** Copies content for the file, since the exporter changes what it is given. */
const copyForFile = (nodes: Mdast.Nodes[]): Mdast.Nodes[] =>
  nodes.map((node) => {
    const copy = { ...node };
    if (isElement(copy)) copy.attributes = escapeAttributes(copy.attributes);
    return 'children' in copy
      ? ({ ...copy, children: copyForFile(copy.children) } as Mdast.Nodes)
      : copy;
  });

/** Puts content that stands on lines of its own on one line. */
function toOneLine(nodes: Mdast.Nodes[]): Mdast.Nodes[] {
  const parts = nodes.flatMap((node): Mdast.Nodes[][] => {
    switch (node.type) {
      case 'mdxJsxFlowElement':
        return [
          [
            {
              ...node,
              type: 'mdxJsxTextElement',
              children: toOneLine(node.children),
            } as Mdast.Nodes,
          ],
        ];
      case 'mdxFlowExpression':
        return [[{ type: 'mdxTextExpression', value: node.value }]];
      case 'code':
        return [[{ type: 'inlineCode', value: node.value }]];
      case 'paragraph':
        return [node.children];
      default:
        if ('children' in node) return [toOneLine(node.children)];
        return 'value' in node ? [[node]] : [];
    }
  });
  return parts.flatMap((part, index) =>
    index ? [{ type: 'text', value: ' ' }, ...part] : part,
  );
}

/** Says whether nothing else stands in the paragraph of the media. */
function $isAloneInBlock(node: LexicalNode): boolean {
  if (node.getPreviousSibling() || node.getNextSibling()) return false;
  const parent = node.getParent();
  if (!parent) return false;
  return parent.isInline()
    ? $isAloneInBlock(parent)
    : $isParagraphNode(parent) || $isListItemNode(parent);
}

/**
 * Writes a video or an audio. One without content is written as HTML. Content
 * needs an element, which can only stand on lines of its own when nothing else
 * shares its paragraph, because the slide could not be read again otherwise.
 */
export function $writeMedia(
  node: LexicalNode,
  name: string,
  attributes: Map<string, string>,
  content: MediaContent | undefined,
): Mdast.Html | MediaElement {
  if (!content) {
    // A detached element in the live document still fetches its source and poster.
    const inert = document.createElement('template').content.ownerDocument;
    const element = inert.createElement(name);
    attributes.forEach((value, key) => element.setAttribute(key, value));
    return { type: 'html', value: element.outerHTML };
  }

  const isBlock = content.type === 'mdxJsxFlowElement';
  const keepsLines = !isBlock || $isAloneInBlock(node);
  const children = copyForFile(content.children);
  return {
    type: keepsLines ? content.type : 'mdxJsxTextElement',
    name,
    attributes: escapeAttributes(
      [...attributes].map(([key, value]) => ({
        type: 'mdxJsxAttribute',
        name: key,
        value,
      })),
    ),
    children: keepsLines ? children : toOneLine(children),
    // A table cell is written as HTML, so it takes the escapes back.
    data: { isEscaped: true },
  } as MediaElement;
}

/** Adds the attributes that the form does not show, in the order of the file. */
export function addOtherAttributes(
  attributes: Map<string, string>,
  rest: Attributes,
) {
  for (const attr of rest) {
    if (attr.type !== 'mdxJsxAttribute') continue;
    if (attr.value === null || attr.value === undefined) {
      attributes.set(attr.name, '');
    } else if (typeof attr.value === 'string') {
      attributes.set(attr.name, attr.value);
    }
  }
}

/** The elements whose content stays as the author wrote it. */
const keepsContent = (node: Mdast.Nodes) =>
  isElement(node) && ['video', 'audio', 'table'].includes(node.name ?? '');

/**
 * Keeps a span that is alone in its element. The editor joins such a span with
 * the element around it when it saves, so that one would get its attributes.
 * An empty text beside the span prevents this and writes nothing. The blocks of
 * the slide share these nodes, so a changed node is a copy.
 */
function keepSpans<T extends Mdast.Nodes>(node: T, isInside = false): T {
  // A link in an untouched field has not gone through the link visitor.
  // Media content and table cells have their own attribute writers.
  if (
    !isInside &&
    isElement(node) &&
    node.name === 'a' &&
    !node.data?.isEscaped
  ) {
    node = {
      ...node,
      attributes: escapeAttributes(node.attributes),
      data: { ...node.data, isEscaped: true },
    };
  }
  if (!('children' in node)) return node;
  const isKept = isInside || keepsContent(node);
  const children: Mdast.Nodes[] = node.children.map((child) =>
    keepSpans(child, isKept),
  );
  const [only] = children;
  if (
    isKept &&
    children.length === 1 &&
    only.type === 'mdxJsxTextElement' &&
    only.name === 'span'
  ) {
    children.push({ type: 'text', value: '' });
  }
  const isSame =
    children.length === node.children.length &&
    children.every((child, index) => child === node.children[index]);
  return isSame ? node : { ...node, children };
}

/**
 * Writes the slide, and then keeps the spans in all its media and tables. This
 * includes those in blocks whose fields are closed, which no visitor of their
 * own writes.
 */
export const LexicalMediaRootVisitor: LexicalExportVisitor<
  LexicalRootNode,
  Mdast.Root
> = {
  testLexicalNode: $isRootNode,
  visitLexicalNode({ lexicalNode, actions }) {
    // The root of the slide holds this same list.
    const children: Mdast.RootContent[] = [];
    actions.addAndStepInto('root', { children }, false);
    actions.visitChildren(lexicalNode, { type: 'root', children });
    children.forEach((child, index) => {
      children[index] = keepSpans(child);
    });
  },
  // The editor has a visitor of its own for the root.
  priority: 1,
};
