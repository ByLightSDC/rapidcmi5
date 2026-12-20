import * as Mdast from 'mdast';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { $createAudioNode } from './AudioNode';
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

export const MdastHtmlAudioVisitor: MdastImportVisitor<Mdast.Html> = {
  testNode: (node) => {
    return node.type === 'html' && node.value.trim().startsWith('<audio');
  },
  visitNode({ mdastNode, lexicalParent }) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = mdastNode.value;
    const audio = wrapper.querySelector('audio');

    if (!audio) {
      throw new Error('Invalid HTML audio');
    }

    const src = audio.getAttribute('src') || audio.src;
    const title = audio.getAttribute('title') || audio.title;
    const id = audio.getAttribute('data-audio-id') || undefined;
    const autoplay = audio.hasAttribute('autoplay');
    const captionSrc = audio.getAttribute('data-caption-src') || undefined;
    // Back-compat: legacy inline transcript text (no file). Preserved and
    // rendered read-only; the editor no longer produces it.
    const captionText = audio.getAttribute('data-caption-text') || undefined;

    const audioNode = $createAudioNode({
      src: src || '',
      title,
      id,
      autoplay,
      captionSrc,
      captionText,
    });

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode();
      paragraph.append(audioNode);
      (lexicalParent as RootNode).append(paragraph);
    } else {
      (lexicalParent as RootNode).append(audioNode);
    }
  },
};

export const MdastJsxAudioVisitor: MdastImportVisitor<
  MdxJsxTextElement | MdxJsxFlowElement
> = {
  testNode: (node) => {
    return (
      (node.type === 'mdxJsxTextElement' ||
        node.type === 'mdxJsxFlowElement') &&
      node.name === 'audio'
    );
  },
  visitNode({ mdastNode, lexicalParent }) {
    const src =
      getAttributeValue(mdastNode, 'src') || getNestedSrc(mdastNode, isSource);
    if (!src) {
      return;
    }

    const title = getAttributeValue(mdastNode, 'title');
    const id = getAttributeValue(mdastNode, 'data-audio-id');
    const autoplayAttr = getAttributeValue(mdastNode, 'autoplay');
    const autoplay = autoplayAttr !== undefined;
    // Back-compat: legacy inline transcript text (no file).
    const captionText = getAttributeValue(mdastNode, 'data-caption-text');
    // A track does not replace an inline transcript, because the text is not
    // saved once the audio has a caption file.
    const captionSrc =
      getAttributeValue(mdastNode, 'data-caption-src') ||
      (captionText ? undefined : getNestedSrc(mdastNode, isCaptionTrack));

    const rest = mdastNode.attributes.filter((a) => {
      return (
        a.type === 'mdxJsxAttribute' &&
        ![
          'src',
          'title',
          'controls',
          'data-audio-id',
          'data-caption-src',
          'data-caption-kind',
          'data-caption-text',
          'autoplay',
          'muted',
        ].includes(a.name)
      );
    });

    const audioNode = $createAudioNode({
      src,
      title,
      rest,
      id,
      autoplay,
      captionSrc,
      captionText: captionText || undefined,
    });

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode();
      paragraph.append(audioNode);
      (lexicalParent as RootNode).append(paragraph);
    } else {
      (lexicalParent as RootNode).append(audioNode);
    }
  },
};
