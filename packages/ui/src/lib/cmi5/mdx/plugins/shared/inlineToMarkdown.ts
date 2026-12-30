import type { Nodes, Paragraph, RootContent } from 'mdast';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { highlightMarkFromMarkdown } from 'mdast-util-highlight-mark';
import {
  type MdxJsxFlowElement,
  type MdxJsxTextElement,
  mdxJsxFromMarkdown,
} from 'mdast-util-mdx-jsx';
import type { Extension } from 'micromark-util-types';
import { useState } from 'react';
import { commentFromMarkdown } from '../html/comment';
import { convertMdastToMarkdown } from '../../util/conversion';
import { isCellElement, isJsxElement } from '../table/cellContents';

export function inlineToMarkdown(children: Paragraph['children']): string {
  return convertMdastToMarkdown({ type: 'paragraph', children }).trim();
}

const mediaElements = ['img', 'video', 'audio', 'a'];

type JsxElement = MdxJsxFlowElement | MdxJsxTextElement;

const hasText = ({ attributes }: JsxElement, name: string) =>
  attributes.some(
    (attribute) =>
      attribute.type === 'mdxJsxAttribute' &&
      attribute.name === name &&
      typeof attribute.value === 'string' &&
      attribute.value !== '',
  );

const hasSource = (node: Nodes): boolean =>
  (isJsxElement(node) && node.name === 'source' && hasText(node, 'src')) ||
  ('children' in node && node.children.some(hasSource));

/** Tells whether a field can show a node and everything inside it. */
function isShown(node: Nodes): boolean {
  if (isJsxElement(node)) {
    if (node.name === 'img') return hasText(node, 'src');
    if (node.name === 'video' || node.name === 'audio') {
      return hasText(node, 'src') || hasSource(node);
    }
    if (node.name === 'a') {
      if (!hasText(node, 'href') || !node.children.length) return false;
    } else if (!isCellElement(node)) {
      return false;
    }
  }
  return !('children' in node) || node.children.every(isShown);
}

/** Turns an element on a line of its own into one that stands among words. */
function toTextElement(element: MdxJsxFlowElement): MdxJsxTextElement {
  const children = element.children.flatMap((child) => {
    if (child.type === 'paragraph') return child.children;
    return child.type === 'mdxJsxFlowElement' ? [toTextElement(child)] : [];
  });
  return { ...element, type: 'mdxJsxTextElement', children };
}

/**
 * Reads media as inline content. Media without words beside it is parsed as
 * blocks, and a field for one line has no place for those. Nothing is read when
 * the field cannot show a part of it, because leaving the field would then
 * remove that part. The field shows the text of the elements instead.
 */
function readMedia(
  nodes: RootContent[],
  markdown: string,
): Paragraph['children'] | undefined {
  const content: Paragraph['children'] = [];
  let end: number | undefined;
  for (const node of nodes) {
    if (
      node.type !== 'mdxJsxFlowElement' ||
      !mediaElements.includes(node.name ?? '') ||
      !isShown(node)
    ) {
      return undefined;
    }
    const start = node.position?.start.offset;
    if (end !== undefined && markdown.slice(end, start)) {
      content.push({ type: 'text', value: ' ' });
    }
    content.push(toTextElement(node));
    end = node.position?.end.offset;
  }
  return content.length ? content : undefined;
}

function readInline(markdown: string, syntaxExtensions: Extension[]) {
  let readError: string | undefined;
  let content: Paragraph['children'] = markdown
    ? [{ type: 'text', value: markdown }]
    : [];
  try {
    // The shared reader omits the highlight handler, which would discard the formatting.
    const { children } = fromMarkdown(markdown, {
      extensions: syntaxExtensions,
      mdastExtensions: [
        commentFromMarkdown,
        mdxJsxFromMarkdown(),
        directiveFromMarkdown(),
        gfmStrikethroughFromMarkdown(),
        highlightMarkFromMarkdown,
      ],
    });
    // The nested editor supplies its own paragraph.
    if (children.length === 1 && children[0].type === 'paragraph') {
      content = children[0].children;
    } else {
      content = readMedia(children, markdown) ?? content;
    }
  } catch {
    readError = 'Could not read the formatting. Showing the original text.';
  }
  return { content, readError };
}

export function useInlineMarkdown(
  markdown: string,
  syntaxExtensions: Extension[],
) {
  const [saveError, setSaveError] = useState<string>();
  const { content, readError } = readInline(markdown, syntaxExtensions);

  /**
   * Returns the Markdown of the draft, or nothing when it has none, and then
   * passes the reason that the field shows to onError.
   */
  function serialize(draft: RootContent[], onError?: (reason: string) => void) {
    try {
      // Both nested editors export the first paragraph's children in inline mode.
      const next = inlineToMarkdown(draft as Paragraph['children']);
      // Preserve the original spelling when the serializer only changes escaping.
      const value =
        next !== markdown && next === inlineToMarkdown(content)
          ? markdown
          : next;
      setSaveError(undefined);
      return value;
    } catch (cause) {
      const reason =
        cause instanceof Error
          ? `Could not save changes. ${cause.message}`
          : 'Could not save changes.';
      setSaveError(reason);
      onError?.(reason);
      return undefined;
    }
  }

  return {
    getContent: (saved: string) => readInline(saved, syntaxExtensions).content,
    serialize,
    error: saveError ?? readError,
  };
}
