import { parseMediaSize } from '@rapid-cmi5/cmi5-build-common';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { $createVideoNode } from './VideoNode';
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import { $createParagraphNode, RootNode } from 'lexical';
import {
  getAttributeValue,
  getSourceSrc,
  otherAttributes,
  readMediaContent,
} from '../mediaContent';

export const MdastJsxVideoVisitor: MdastImportVisitor<
  MdxJsxTextElement | MdxJsxFlowElement
> = {
  testNode: (node) => {
    return (
      (node.type === 'mdxJsxTextElement' ||
        node.type === 'mdxJsxFlowElement') &&
      node.name === 'video'
    );
  },
  visitNode({ mdastNode, lexicalParent }) {
    const src = getAttributeValue(mdastNode, 'src') || '';
    const content = readMediaContent(mdastNode);
    if (!src && !getSourceSrc(content)) {
      return;
    }

    const title = getAttributeValue(mdastNode, 'title');
    const videoId = getAttributeValue(mdastNode, 'data-video-id');
    const autoplayAttr = getAttributeValue(mdastNode, 'autoplay');
    const autoplay = autoplayAttr !== undefined;
    const captionSrc =
      getAttributeValue(mdastNode, 'data-caption-src') || undefined;

    const rest = otherAttributes(mdastNode, [
      'src',
      'title',
      'height',
      'width',
      'controls',
      'data-video-id',
      'data-caption-src',
      'autoplay',
      // The autoplay setting writes both, and muted alone is a choice of its own.
      ...(autoplay ? ['muted'] : []),
    ]);

    const videoNode = $createVideoNode({
      src,
      title,
      width: parseMediaSize(getAttributeValue(mdastNode, 'width')),
      height: parseMediaSize(getAttributeValue(mdastNode, 'height')),
      rest,
      videoId,
      autoplay,
      captionSrc,
      content,
    });

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode();
      paragraph.append(videoNode);
      (lexicalParent as RootNode).append(paragraph);
    } else {
      (lexicalParent as RootNode).append(videoNode);
    }
  },
};
