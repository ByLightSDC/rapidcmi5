import type { DirectiveDescriptor } from '@mdxeditor/editor';
import * as Mdast from 'mdast';
import type {} from 'mdast-util-directive';
import type {} from 'mdast-util-mdx-jsx';
import { extractRows } from '../table/methods';

/**
 * The attributes that the editor reads as text. An expression in one of them
 * stops the editor, or is saved as "[object Object]" or not at all.
 */
const textAttributes = new Map([
  ['a', ['href']],
  [
    'audio',
    ['src', 'title', 'data-audio-id', 'data-caption-src', 'data-caption-text'],
  ],
  ['img', ['src', 'alt', 'title', 'id', 'href']],
  ['source', ['src']],
  ['track', ['src']],
  ['video', ['src', 'title', 'data-video-id', 'data-caption-src', 'poster']],
]);

/**
 * Tells which element the editor would stop on or damage, and why. The notice
 * of the slide ends the sentence.
 * @param node The content of the slide, or a part of it
 * @param descriptors The blocks of the editor
 * @param isInMedia Whether the part is inside a video or audio, which reads the
 * address of each source and track. The editor keeps other ones as they are.
 */
export function getUnreadableReason(
  node: Mdast.Nodes,
  descriptors: DirectiveDescriptor[],
  isInMedia = false,
): string | undefined {
  // A block without fields for its content writes it back as it is.
  if (
    (node.type === 'containerDirective' ||
      node.type === 'leafDirective' ||
      node.type === 'textDirective') &&
    !descriptors.find(({ testNode }) => testNode(node))?.hasChildren
  ) {
    return undefined;
  }
  let isMedia = isInMedia;
  if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
    const name = node.name ?? '';
    const line = node.position ? ` on line ${node.position.start.line}` : '';
    const isRead = isInMedia || (name !== 'source' && name !== 'track');
    for (const attribute of node.attributes) {
      if (
        isRead &&
        attribute.type === 'mdxJsxAttribute' &&
        attribute.value !== null &&
        typeof attribute.value === 'object' &&
        textAttributes.get(name)?.includes(attribute.name)
      ) {
        return (
          `The <${name}>${line} has an expression in curly braces as its ` +
          `${attribute.name}. Rich text needs a value in quotes there`
        );
      }
    }
    if (name === 'table' && extractRows(node).length === 0) {
      return `The <table>${line} has no rows`;
    }
    isMedia ||= name === 'video' || name === 'audio';
  }
  if (!('children' in node)) return undefined;
  for (const child of node.children) {
    const reason = getUnreadableReason(child, descriptors, isMedia);
    if (reason) return reason;
  }
  return undefined;
}
