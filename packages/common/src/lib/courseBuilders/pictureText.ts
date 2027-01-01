import { visit } from 'unist-util-visit';
import { parseSlideMarkdown } from './courseParser';

/**
 * Counts the pictures of a slide that have no text for learners who cannot see
 * them. Empty text can be a choice, because a picture can be decoration.
 */
export function countPicturesWithoutText(markdown: string) {
  // Most slides have no picture, and reading a slide takes time.
  if (!markdown.includes('![') && !markdown.includes('<img')) return 0;
  const tree = parseSlideMarkdown(markdown);
  if (!tree) return 0;
  let pictures = 0;
  const count = (text: unknown) => {
    if (!text || (typeof text === 'string' && !text.trim())) pictures++;
  };
  visit(tree, (node) => {
    if (node.type === 'image' || node.type === 'imageReference')
      count(node.alt);
    else if (
      (node.type === 'mdxJsxFlowElement' ||
        node.type === 'mdxJsxTextElement') &&
      node.name === 'img'
    )
      count(
        node.attributes.find(
          (attribute) =>
            attribute.type === 'mdxJsxAttribute' && attribute.name === 'alt',
        )?.value,
      );
  });
  return pictures;
}
