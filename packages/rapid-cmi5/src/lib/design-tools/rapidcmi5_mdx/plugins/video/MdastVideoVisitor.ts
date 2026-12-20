import * as Mdast from 'mdast';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { $createVideoNode } from './VideoNode';
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import { $createParagraphNode, RootNode } from 'lexical';

function getAttributeValue(
  node: MdxJsxTextElement | MdxJsxFlowElement,
  attributeName: string,
) {
  const attribute = node.attributes.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === attributeName,
  );
  if (!attribute) {
    return undefined;
  }
  return attribute.value as string | undefined;
}

const isSource = (element: MdxJsxTextElement | MdxJsxFlowElement) =>
  element.name === 'source';

/**
 * Tells a caption track from chapters, metadata and other timed text. A track
 * without a kind holds subtitles, and one with an unknown kind holds metadata.
 */
const isCaptionTrack = (element: MdxJsxTextElement | MdxJsxFlowElement) => {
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
  node: Mdast.Parents,
  accepts: (element: MdxJsxTextElement | MdxJsxFlowElement) => boolean,
): string | undefined {
  for (const child of node.children) {
    if (!('children' in child)) {
      continue;
    }
    const src =
      (child.type === 'mdxJsxTextElement' ||
        child.type === 'mdxJsxFlowElement') &&
      accepts(child)
        ? getAttributeValue(child, 'src')
        : getNestedSrc(child, accepts);
    if (typeof src === 'string' && src) {
      return src;
    }
  }
  return undefined;
}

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
    const src =
      getAttributeValue(mdastNode, 'src') || getNestedSrc(mdastNode, isSource);
    if (!src) {
      return;
    }

    const title = getAttributeValue(mdastNode, 'title');
    const height = getAttributeValue(mdastNode, 'height');
    const width = getAttributeValue(mdastNode, 'width');
    const videoId = getAttributeValue(mdastNode, 'data-video-id');
    const autoplayAttr = getAttributeValue(mdastNode, 'autoplay');
    const autoplay = autoplayAttr !== undefined;
    const captionSrc =
      getAttributeValue(mdastNode, 'data-caption-src') ||
      getNestedSrc(mdastNode, isCaptionTrack);

    const rest = mdastNode.attributes.filter((a) => {
      return (
        a.type === 'mdxJsxAttribute' &&
        ![
          'src',
          'title',
          'height',
          'width',
          'controls',
          'data-video-id',
          'data-caption-src',
          'autoplay',
          'muted',
        ].includes(a.name)
      );
    });

    const videoNode = $createVideoNode({
      src,
      title,
      width: width ? parseInt(width, 10) : undefined,
      height: height ? parseInt(height, 10) : undefined,
      rest,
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
