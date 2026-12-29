import { parseMediaSize } from '@rapid-cmi5/cmi5-build-common';
import * as Mdast from 'mdast';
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

export const MdastHtmlVideoVisitor: MdastImportVisitor<Mdast.Html> = {
  testNode: (node) => {
    return node.type === 'html' && node.value.trim().startsWith('<video');
  },
  visitNode({ mdastNode, lexicalParent }) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = mdastNode.value;
    const video = wrapper.querySelector('video');

    if (!video) {
      throw new Error('Invalid HTML video');
    }

    const src = video.src;
    const title = video.title;
    const width = video.width;
    const height = video.height;
    const videoId = video.getAttribute('data-video-id') || undefined;
    const autoplay = video.hasAttribute('autoplay');
    const captionSrc = video.getAttribute('data-caption-src') || undefined;

    const videoNode = $createVideoNode({
      src: src || '',
      title,
      width,
      height,
      videoId,
      autoplay,
      captionSrc,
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
