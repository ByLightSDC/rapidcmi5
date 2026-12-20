import {
  $isGenericHTMLNode,
  GenericHTMLNode,
  LexicalExportVisitor,
} from '@mdxeditor/editor';
import * as Mdast from 'mdast';
import { $isFootnoteDefinitionGroupNode } from './methods';

/**
 * Visits Lexical HTML ol tag
 * visit definitions
 *
 * NOTE: this must ONLY match the footnote definition `<ol>` wrapper. It
 * previously tested `$isGenericHTMLNode` (ANY GenericHTMLNode) at priority 1,
 * which silently swallowed every other raw HTML element — e.g. `<span lang>` —
 * emitting only their children and dropping tag + attributes. Scope it to the
 * `ol` inside a definition group so other generic HTML elements, including an
 * author's own `<ol>`, fall through to their own visitors.
 */
export const LexicalFootnoteHTMLVisitor: LexicalExportVisitor<
  GenericHTMLNode,
  Mdast.Html
> = {
  testLexicalNode: (node): node is GenericHTMLNode =>
    $isGenericHTMLNode(node) &&
    node.getTag() === 'ol' &&
    $isFootnoteDefinitionGroupNode(node.getParent()),
  visitLexicalNode({ actions, lexicalNode, mdastParent }) {
    // we don't need to render the OL tag
    // just visit the children which are footnote definitions
    actions.visitChildren(lexicalNode, mdastParent);
  },
  priority: 1,
};
