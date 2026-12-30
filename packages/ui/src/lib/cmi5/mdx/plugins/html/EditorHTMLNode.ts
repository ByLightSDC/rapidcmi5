import { GenericHTMLNode } from '@mdxeditor/editor';
import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import type { LexicalNodeReplacement, NodeKey } from 'lexical';
import { isPlainAttribute } from '../../../markdown/authorAttributes';

// Keep the full attributes on the node for Markdown, history and clipboard.
// Only the browser element needs a filtered view of them.
export class EditorHTMLNode extends GenericHTMLNode {
  static override getType() {
    return 'editor-html';
  }

  static from(node: GenericHTMLNode, key?: NodeKey) {
    return new EditorHTMLNode(
      node.getTag(),
      node.getNodeType(),
      node.getAttributes(),
      key,
    );
  }

  static override clone(node: EditorHTMLNode) {
    return EditorHTMLNode.from(node, node.getKey());
  }

  // The original importer calls the registered replacement below.
  static override importJSON = GenericHTMLNode.importJSON;

  override exportJSON() {
    return Object.assign(super.exportJSON(), { type: this.getType() });
  }

  override createDOM() {
    const tag = this.getTag();
    if (tag.toLowerCase() === 'script') {
      const placeholder = document.createElement('span');
      placeholder.hidden = true;
      return placeholder;
    }
    const element = document.createElement(tag);
    for (const { name, value } of this.getAttributes()) {
      if (!isPlainAttribute(name)) continue;
      if (
        /^(?:src|href|xlink:href)$/i.test(name) &&
        (typeof value !== 'string' || !isSlideAddress(value))
      )
        continue;
      element.setAttribute(name, String(value));
    }
    return element;
  }
}

export const editorHtmlReplacement: LexicalNodeReplacement = {
  replace: GenericHTMLNode,
  with: EditorHTMLNode.from,
  withKlass: EditorHTMLNode,
};
