import { MdastImportVisitor, syntaxExtensions$ } from '@mdxeditor/editor';
import { Realm } from '@mdxeditor/gurx';
import * as Mdast from 'mdast';
import { visit } from 'unist-util-visit';
import { convertMarkdownToMdast } from '../../util/conversion';
import { isJsxElement } from '../table/cellContents';

declare module 'mdast' {
  interface Data {
    /** Whether the content was read from the raw HTML that a block holds. */
    isStoredHtml?: boolean;
  }
}

/**
 * Imports raw HTML by reading it as the source of a slide.
 *
 * A slide that is opened holds elements and no raw HTML. A field inside a block
 * passes its tables and sized images to the block as raw HTML, which is met when
 * the content of that block is imported again. The other visitors then import
 * the elements, so the content is the same as after opening the saved slide.
 * @param realm The realm of the document
 */
export const createRawHtmlVisitor = (
  realm: Realm,
): MdastImportVisitor<Mdast.Html> => ({
  testNode: 'html',
  visitNode({ mdastNode, lexicalParent, actions }) {
    const content = convertMarkdownToMdast(
      mdastNode.value,
      realm.getValue(syntaxExtensions$),
    );
    visit(content, (node) => {
      if (isJsxElement(node)) node.data = { ...node.data, isStoredHtml: true };
    });
    actions.visitChildren(content, lexicalParent);
  },
  // The visitors for one element, such as a video, read its raw HTML themselves.
  priority: -100,
});
