import * as Mdast from 'mdast';
import { LexicalExportVisitor } from '@mdxeditor/editor';
import { AudioNode, $isAudioNode } from './AudioNode';
import { $writeMedia, addOtherAttributes, MediaElement } from '../mediaContent';

/**
 * Exports audio as <audio /> elements, with what the author wrote in them
 */
export const LexicalAudioVisitor: LexicalExportVisitor<
  AudioNode,
  Mdast.Html | MediaElement
> = {
  testLexicalNode: $isAudioNode,
  visitLexicalNode({ mdastParent, lexicalNode, actions }) {
    const attributes = new Map<string, string>();
    const id = lexicalNode.getId(); // ✅ Get id for persistence

    // A file named by a source in the element is not written a second time.
    const src = lexicalNode.getOwnSrc();
    if (src || !lexicalNode.getSrc()) attributes.set('src', src);
    attributes.set('controls', 'true');
    attributes.set('data-audio-id', id); // ✅ Add id for persistence

    const title = lexicalNode.getTitle();
    if (title) {
      attributes.set('title', title);
    }

    if (lexicalNode.getAutoplay()) {
      attributes.set('autoplay', 'true');
      attributes.set('muted', 'true');
    }

    addOtherAttributes(attributes, lexicalNode.getRest());

    // Transcript is a caption file (`.vtt` or `.txt`) referenced by
    // data-caption-src; its content decides timed-vs-plain at render time.
    const captionSrc = lexicalNode.getOwnCaptionSrc();
    if (captionSrc) {
      attributes.set('data-caption-src', captionSrc);
    }

    // Back-compat: legacy content authored with inline text (no file) is
    // round-tripped so re-saving never drops an existing transcript. The
    // editor no longer produces this attribute for new content.
    const captionText = lexicalNode.getCaptionText();
    if (!captionSrc && captionText) {
      attributes.set('data-caption-text', captionText);
    }

    actions.appendToParent(
      mdastParent,
      $writeMedia(lexicalNode, 'audio', attributes, lexicalNode.getContent()),
    );
  },
};
