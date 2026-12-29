import { $isLinkNode, LinkNode } from '@lexical/link';
import type { LexicalExportVisitor } from '@mdxeditor/editor';
import { isLinkInCell } from '@rapid-cmi5/ui';
import { $getState, $setState, createState, type LexicalNode } from 'lexical';
import type { MdxJsxAttribute, MdxJsxTextElement } from 'mdast-util-mdx-jsx';
import {
  escapeAttributes,
  type MediaElement,
  withAttribute,
} from '../mediaContent';

/** The attributes that the editor keeps on every link by itself. */
const ownAttributes = ['href', 'title'];

/**
 * Accepts plain attributes. Scripts, expressions, another spelling of an own
 * attribute and a target that names no window are not kept.
 */
const isKept = (
  attribute: MediaElement['attributes'][number],
): attribute is MdxJsxAttribute =>
  attribute?.type === 'mdxJsxAttribute' &&
  (typeof attribute.value === 'string' ||
    attribute.value === null ||
    attribute.value === undefined) &&
  !/^on/i.test(attribute.name) &&
  (ownAttributes.includes(attribute.name) ||
    !ownAttributes.includes(attribute.name.toLowerCase())) &&
  (attribute.name.toLowerCase() !== 'target' || !!attribute.value);

/** Reads the kept attributes. Only the first of those with one name counts. */
const readAttributes = (
  attributes: MediaElement['attributes'],
): MdxJsxAttribute[] => {
  const names = new Set<string>();
  return attributes.filter(isKept).filter(({ name }) => {
    const isFirst = !names.has(name.toLowerCase());
    names.add(name.toLowerCase());
    return isFirst;
  });
};

const linkAttributes = createState('linkAttributes', {
  parse: (value): MdxJsxAttribute[] =>
    Array.isArray(value) ? readAttributes(value) : [],
});

/** Gives the attributes of a link when a Markdown link could not hold them. */
export const getLinkAttributes = (element: MediaElement): MdxJsxAttribute[] => {
  const attributes = readAttributes(element.attributes);
  return attributes.every(({ name }) => ownAttributes.includes(name))
    ? []
    : attributes;
};

/**
 * Keeps the attributes that an author gave to a link. A link that is written as
 * an element replaces the lesson when it has no target, so one is added. This
 * includes a download, because a browser opens a file of another site instead.
 * A link in a table cell gets none, because the player shows cells as they are
 * written.
 */
export function $keepLinkAttributes(link: LinkNode, element: MediaElement) {
  const attributes = getLinkAttributes(element);
  if (!attributes.length) {
    // Markdown would change the spelling of an escaped entity in an HTML address.
    if (/&#?\w+;/.test(link.getURL())) {
      $setState(link, linkAttributes, readAttributes(element.attributes));
    }
    return;
  }
  const target: MdxJsxAttribute = {
    type: 'mdxJsxAttribute',
    name: 'target',
    value: '_blank',
  };
  const hasTarget = attributes.some(
    ({ name }) => name.toLowerCase() === 'target',
  );
  $setState(
    link,
    linkAttributes,
    isLinkInCell(element) || hasTarget ? attributes : [...attributes, target],
  );
}

/** Reads the address as a browser does, which ignores spaces before it. */
const opensPage = (url: string) => {
  try {
    const { protocol } = new URL(url, 'https://example.com');
    return ['http:', 'https:', 'mailto:', 'sms:', 'tel:'].includes(protocol);
  } catch {
    return false;
  }
};

/**
 * Writes a link with further attributes as an element. Other links, and those
 * with an address that opens no page, are written as Markdown.
 */
export const LexicalLinkElementVisitor: LexicalExportVisitor<
  LinkNode,
  MdxJsxTextElement
> = {
  testLexicalNode: (node: LexicalNode): node is LinkNode =>
    $isLinkNode(node) &&
    $getState(node, linkAttributes).length > 0 &&
    opensPage(node.getURL()),
  visitLexicalNode({ lexicalNode, actions }) {
    const attributes = withAttribute(
      withAttribute(
        $getState(lexicalNode, linkAttributes),
        'href',
        lexicalNode.getURL(),
      ),
      'title',
      lexicalNode.getTitle() ?? '',
    );
    actions.addAndStepInto('mdxJsxTextElement', {
      name: 'a',
      attributes: escapeAttributes(attributes),
      // A table cell is written as HTML, so it takes the escapes back.
      data: { isEscaped: true },
    });
  },
  priority: 10,
};
