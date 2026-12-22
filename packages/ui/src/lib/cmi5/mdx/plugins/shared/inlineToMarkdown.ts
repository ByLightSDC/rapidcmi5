import type { Paragraph, RootContent } from 'mdast';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { highlightMarkFromMarkdown } from 'mdast-util-highlight-mark';
import { mdxJsxFromMarkdown } from 'mdast-util-mdx-jsx';
import type { Extension } from 'micromark-util-types';
import { useState } from 'react';
import { convertMdastToMarkdown } from '../../util/conversion';

export function inlineToMarkdown(children: Paragraph['children']): string {
  return convertMdastToMarkdown({ type: 'paragraph', children }).trim();
}

export function useInlineMarkdown(
  markdown: string,
  syntaxExtensions: Extension[],
) {
  const [saveError, setSaveError] = useState<string>();
  let readError: string | undefined;
  let content: Paragraph['children'] = markdown
    ? [{ type: 'text', value: markdown }]
    : [];
  try {
    // The shared reader omits the highlight handler, which would discard the formatting.
    const { children } = fromMarkdown(markdown, {
      extensions: syntaxExtensions,
      mdastExtensions: [
        mdxJsxFromMarkdown(),
        directiveFromMarkdown(),
        gfmStrikethroughFromMarkdown(),
        highlightMarkFromMarkdown,
      ],
    });
    // The nested editor supplies its own paragraph.
    if (children.length === 1 && children[0].type === 'paragraph') {
      content = children[0].children;
    }
  } catch {
    readError = 'Could not read the formatting. Showing the original text.';
  }

  /**
   * Returns the Markdown of the draft, or nothing when it has none, and then
   * passes the reason that the field shows to onError.
   */
  function serialize(
    draft: RootContent[],
    onError?: (reason: string) => void,
  ) {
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
    getContent: () => content,
    serialize,
    error: saveError ?? readError,
  };
}
