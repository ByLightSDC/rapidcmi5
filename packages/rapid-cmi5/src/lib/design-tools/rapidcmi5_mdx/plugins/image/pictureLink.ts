import { $isLinkNode, LinkNode } from '@lexical/link';
import { $findMatchingParent, $unwrapNode } from '@lexical/utils';
import type { LexicalNode } from 'lexical';
import type { ImageNode } from './ImageNode';

/** Finds the link that a picture shares with its title or with words. */
export const $getLinkAround = (node: LexicalNode | null): LinkNode | null =>
  node && $findMatchingParent(node, $isLinkNode);

/**
 * Points the link of a picture to another address, or removes it. A link around
 * the picture is changed itself, so that no second one is written inside it.
 */
export function $setPictureLink(image: ImageNode, href: string | undefined) {
  const link = image.getHref() ? null : $getLinkAround(image);
  if (!link) {
    image.setHref(href);
  } else if (href) {
    link.setURL(href);
  } else {
    $unwrapNode(link);
  }
}
