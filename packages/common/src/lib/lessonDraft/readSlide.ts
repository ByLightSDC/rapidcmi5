import type { Root } from 'mdast';
import { parseSlideMarkdown } from '../courseBuilders/courseParser';

/** Reads a slide, or says why it cannot be read. */
export function readSlide(markdown: string): Root | string {
  try {
    const root = parseSlideMarkdown(markdown, '', true, true);
    if (root) return root;
  } catch (error) {
    return readingProblem(error instanceof Error ? error.message : `${error}`);
  }
  return 'The slide cannot be read.';
}

/** Gives an error of the parser the words that help an assistant. */
function readingProblem(message: string): string {
  // The place of an open tag in brackets is better than where the text ends.
  const [, line] =
    /\((\d+):\d+-/.exec(message) ?? /(?:^|\s)(\d+):\d+/.exec(message) ?? [];
  const place = line ? `Line ${line}: ` : '';
  if (message.includes('to create a comment'))
    return `${place}a slide has no comments. Leave it out.`;
  if (message.includes('to create a link'))
    return `${place}write a link as [text](address), without angle brackets.`;
  return `${place}text such as <name> or a < b belongs in backticks. The parser says: ${message.trim()}`;
}
