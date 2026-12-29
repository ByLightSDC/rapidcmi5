import * as Mdast from 'mdast';
import { LexicalExportVisitor } from '@mdxeditor/editor';
import { VideoNode, $isVideoNode } from './VideoNode';
import { $writeMedia, addOtherAttributes, MediaElement } from '../mediaContent';

/**
 * Exports videos as <video /> elements, with what the author wrote in them
 */
export const LexicalVideoVisitor: LexicalExportVisitor<
  VideoNode,
  Mdast.Html | MediaElement
> = {
  testLexicalNode: $isVideoNode,
  visitLexicalNode({ mdastParent, lexicalNode, actions }) {
    const attributes = new Map<string, string>();

    // A file named by a source in the element is not written a second time.
    const src = lexicalNode.getOwnSrc();
    if (src || !lexicalNode.getSrc()) attributes.set('src', src);
    attributes.set('controls', 'true');

    // ✅ Add videoId for persistence (BEFORE other attributes)
    const videoId = lexicalNode.getVideoId();
    attributes.set('data-video-id', videoId);

    if (lexicalNode.getHeight() !== 'inherit') {
      attributes.set('height', String(lexicalNode.getHeight()));
    }
    if (lexicalNode.getWidth() !== 'inherit') {
      attributes.set('width', String(lexicalNode.getWidth()));
    }

    const title = lexicalNode.getTitle();
    if (title) {
      attributes.set('title', title);
    }

    if (lexicalNode.getAutoplay()) {
      attributes.set('autoplay', 'true');
      attributes.set('muted', 'true');
    }

    addOtherAttributes(attributes, lexicalNode.getRest());

    const captionSrc = lexicalNode.getOwnCaptionSrc();
    if (captionSrc) {
      attributes.set('data-caption-src', captionSrc);
    }

    actions.appendToParent(
      mdastParent,
      $writeMedia(lexicalNode, 'video', attributes, lexicalNode.getContent()),
    );
  },
};
