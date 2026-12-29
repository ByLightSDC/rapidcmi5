import * as Mdast from 'mdast';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { $createAudioNode } from './AudioNode';
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import { $createParagraphNode, RootNode } from 'lexical';
import {
  getAttributeValue,
  getSourceSrc,
  otherAttributes,
  readMediaContent,
} from '../mediaContent';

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
    const src = getAttributeValue(mdastNode, 'src') || '';
    const content = readMediaContent(mdastNode);
    if (!src && !getSourceSrc(content)) {
      return;
    }

    const title = getAttributeValue(mdastNode, 'title');
    const id = getAttributeValue(mdastNode, 'data-audio-id');
    const autoplayAttr = getAttributeValue(mdastNode, 'autoplay');
    const autoplay = autoplayAttr !== undefined;
    // Back-compat: legacy inline transcript text (no file).
    const captionText = getAttributeValue(mdastNode, 'data-caption-text');
    const captionSrc =
      getAttributeValue(mdastNode, 'data-caption-src') || undefined;

    const rest = otherAttributes(mdastNode, [
      'src',
      'title',
      'controls',
      'data-audio-id',
      'data-caption-src',
      'data-caption-kind',
      'data-caption-text',
      'autoplay',
      // The autoplay setting writes both, and muted alone is a choice of its own.
      ...(autoplay ? ['muted'] : []),
    ]);

    const audioNode = $createAudioNode({
      src,
      title,
      rest,
      id,
      autoplay,
      captionSrc,
      captionText: captionText || undefined,
      content,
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
