import { GenericHTMLNode } from '@mdxeditor/editor';
import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { LinkNode } from '@lexical/link';
import { isBlockDomNode } from '@lexical/utils';
import {
  $createLineBreakNode,
  $createTextNode,
  $createParagraphNode,
  $isElementNode,
  $isLineBreakNode,
  type LexicalNode,
} from 'lexical';
import type {
  DOMConversionMap,
  LexicalNodeReplacement,
  NodeKey,
} from 'lexical';
import { isPlainAttribute } from '../../../markdown/authorAttributes';

// Markdown links hold inline content. Preserve the boundaries of nested blocks
// without adding extra breaks for each wrapper around the same text.
function linkContents(children: LexicalNode[]) {
  const result: LexicalNode[] = [];
  let breakBefore = false;
  function append(node: LexicalNode) {
    if ($isElementNode(node) && !node.isInline()) {
      breakBefore = true;
      node.getChildren().forEach(append);
      breakBefore = true;
      return;
    }
    if (
      breakBefore &&
      result.length &&
      !$isLineBreakNode(result.at(-1)) &&
      !$isLineBreakNode(node)
    )
      result.push($createLineBreakNode());
    result.push(node);
    breakBefore = false;
  }
  children.forEach(append);
  return result;
}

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

  // Let the usual converters read valid addresses. A rejected link keeps
  // its text without copying the address into the slide.
  static override importDOM(): DOMConversionMap {
    const skip = { conversion: () => ({ node: null }), priority: 4 } as const;
    const media = (element: HTMLElement) => {
      const src =
        element.getAttribute('src')?.trim() ||
        (element.localName === 'img'
          ? element.getAttribute('data-src')
          : element.querySelector(':scope > source[src]')?.getAttribute('src')
        )?.trim();
      if (src && isSlideAddress(src, 'media')) {
        // The media converters read src directly from the detached clipboard element.
        element.setAttribute('src', src);
        return null;
      }
      if (element.textContent?.trim()) return skip;
      const link = element.closest('a')?.getAttribute('href');
      const label =
        element.getAttribute('alt')?.trim() ||
        element.title.trim() ||
        (link && isSlideAddress(link) ? link : '') ||
        (element.localName === 'audio'
          ? 'Audio'
          : element.localName === 'video'
            ? 'Video'
            : '');
      const inline = element.closest('a,p,li,td,th,h1,h2,h3,h4,h5,h6');
      if (!inline && !label) return skip;
      return {
        priority: 4 as const,
        conversion: () => {
          if (!inline)
            return {
              node: $createParagraphNode().append($createTextNode(label)),
            };
          // Lexical trims whitespace on both sides of a media element.
          const before = element.previousSibling?.textContent ?? '';
          const after = element.nextSibling?.textContent ?? '';
          const text = label
            ? (before.trim() ? ' ' : '') + label + (after.trim() ? ' ' : '')
            : /\s$/.test(before) || /^\s/.test(after)
              ? ' '
              : '';
          return { node: text ? $createTextNode(text) : null };
        },
      };
    };
    return {
      a: (element) => {
        const href = element.getAttribute('href')?.trim();
        if (!href || !isSlideAddress(href)) return skip;
        const link = LinkNode.importDOM()?.['a']?.(element);
        if (!link) return null;
        return {
          priority: 4,
          conversion: (node) => {
            const anchor = link.conversion(node)?.node ?? null;
            if (
              anchor instanceof LinkNode &&
              Array.from(node.querySelectorAll('*')).some(isBlockDomNode)
            ) {
              // Flatten the card inside its link while keeping adjacent cards apart.
              return {
                node: $createParagraphNode(),
                after: (children) => [anchor.append(...linkContents(children))],
              };
            }
            return { node: anchor, after: linkContents };
          },
        };
      },
      pre: (element) => {
        // The code importer reads the language from the pre element only.
        const code = element.querySelector(':scope > code:only-child');
        const language = code
          ?.getAttribute('class')
          ?.match(/(?:^|\s)language-([a-z0-9_+#.-]+)(?:\s|$)/i)?.[1];
        if (language && !element.hasAttribute('data-language')) {
          element.setAttribute('data-language', language);
        }
        return null;
      },
      img: media,
      audio: media,
      video: media,
    };
  }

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
