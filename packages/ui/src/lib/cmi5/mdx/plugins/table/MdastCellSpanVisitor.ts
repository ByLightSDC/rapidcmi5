import {
  isMdastHTMLNode,
  MdastHTMLNode,
  MdastImportVisitor,
} from '@mdxeditor/editor';
import * as Mdast from 'mdast';

const hasOwnStyle = (node: Mdast.Nodes) =>
  'attributes' in node &&
  Array.isArray(node.attributes) &&
  node.attributes.some(
    (attribute) =>
      attribute.type === 'mdxJsxAttribute' && attribute.name === 'style',
  );

/**
 * Imports a `<span>` whose only attribute is `style`, which is how text color
 * is saved, into the editor of a table cell.
 *
 * A text node reads its style and its format from its direct parent only. So
 * the style is also given to the nodes inside the span, except to an element
 * with a style of its own, and the span takes over the format of the nodes
 * around it. Without this, editing a cell removes the color or the format of
 * text that has both.
 *
 * It must not be used outside table cells. A cell is saved as HTML, but the
 * rest of a slide is saved as Markdown, where the marks of text with several
 * formats can touch each other and become visible to the learner.
 *
 * The priority is above the -100 of the visitors that otherwise read the span.
 */
export const MdastCellSpanVisitor: MdastImportVisitor<MdastHTMLNode> = {
  testNode: (node) =>
    isMdastHTMLNode(node) &&
    node.name === 'span' &&
    node.attributes.length === 1 &&
    node.attributes[0].type === 'mdxJsxAttribute' &&
    node.attributes[0].name === 'style',
  visitNode({ mdastNode, actions, lexicalParent }) {
    const style = mdastNode.attributes[0].value as string;
    const addStyleToTree = (node: Mdast.Parent) => {
      actions.addStyle(style, node);
      for (const child of node.children) {
        if ('children' in child && !hasOwnStyle(child)) {
          addStyleToTree(child);
        }
      }
    };
    addStyleToTree(mdastNode);

    // Adding no format of its own copies the format of the parent to the span.
    actions.addFormatting(0, mdastNode);
    actions.visitChildren(mdastNode, lexicalParent);
  },
  priority: -50,
};
