import {
  $createQuoteNode,
  $isQuoteNode,
  type HeadingTagType,
} from '@lexical/rich-text';
import { $setBlocksType } from '@lexical/selection';
import { $wrapNodeInElement } from '@lexical/utils';
import { activeEditor$ } from '@mdxeditor/editor';
import { useCellValue } from '@mdxeditor/gurx';
import { $createTocHeadingNode, githubSlugger$ } from '@rapid-cmi5/ui';
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
} from 'lexical';

/** Leave the unselected paragraphs on either side of the line in quotes. */
function $unquote(line: ElementNode) {
  const quote = line.getParent();
  if (!$isQuoteNode(quote)) return;
  if (!line.getPreviousSibling()) {
    quote.insertBefore(line);
  } else {
    const rest = line.getNextSiblings();
    if (rest.length) quote.insertAfter($createQuoteNode().append(...rest));
    quote.insertAfter(line);
  }
  if (quote.isEmpty()) quote.remove();
}

export function useBlockType() {
  const editor = useCellValue(activeEditor$);
  return (type: 'paragraph' | 'quote' | HeadingTagType) => {
    editor?.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const text = selection.getTextContent();
      const lines: ElementNode[] = [];
      $setBlocksType(selection, () => {
        // Markdown expects a paragraph around the inline parts of each quoted line.
        const line =
          type === 'paragraph' || type === 'quote'
            ? $createParagraphNode()
            : $createTocHeadingNode(type, githubSlugger$.slug(text));
        lines.push(line);
        return line;
      });
      for (const line of lines) {
        if (type !== 'quote') $unquote(line);
        else if (!$isQuoteNode(line.getParent()))
          $wrapNodeInElement(line, $createQuoteNode);
      }
    });
    // The block type menu restores focus when it closes.
    setTimeout(() => editor?.focus());
  };
}
