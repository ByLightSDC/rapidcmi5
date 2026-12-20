import { $createGenericHTMLNode, GenericHTMLNode } from '@mdxeditor/editor';
import { $getRoot, createEditor } from 'lexical';
import { FootnoteDefinitionGroupNode } from './FootnoteDefinitionGroupNode';
import { FootnoteDefinitionNode } from './FootnoteDefinitionNode';
import { FootnoteReferenceNode } from './FootnoteReferenceNode';
import { LexicalFootnoteHTMLVisitor } from './LexicalFootnoteHtmlVisitor';
import { $createFootnoteDefinitionGroupNode } from './methods';

// Jest cannot load the real package, so this stands in for its HTML node.
jest.mock('@mdxeditor/editor', () => {
  const { ElementNode } = jest.requireActual('lexical');
  class GenericHTMLNode extends ElementNode {
    __tag: string;
    static getType() {
      return 'generic-html';
    }
    static clone(node: GenericHTMLNode) {
      return new GenericHTMLNode(node.__tag, node['__key']);
    }
    constructor(tag = 'ol', key?: string) {
      super(key);
      this.__tag = tag;
    }
    getTag() {
      return this.__tag;
    }
  }
  return {
    Cell: jest.fn(),
    Signal: jest.fn(),
    voidEmitter: jest.fn(),
    GenericHTMLNode,
    $createGenericHTMLNode: (tag: string) => new GenericHTMLNode(tag),
    $isGenericHTMLNode: (node: unknown) => node instanceof GenericHTMLNode,
  };
});

describe('LexicalFootnoteHTMLVisitor', () => {
  it('claims only the list of a footnote definition group', () => {
    const editor = createEditor({
      nodes: [
        GenericHTMLNode,
        FootnoteReferenceNode,
        FootnoteDefinitionNode,
        FootnoteDefinitionGroupNode,
      ],
      onError: (error) => {
        throw error;
      },
    });
    const results: Record<string, boolean | undefined> = {};

    editor.update(
      () => {
        const authorList = $createGenericHTMLNode(
          'ol',
          'mdxJsxFlowElement',
          [],
        );
        const footnoteList = $createGenericHTMLNode(
          'ol',
          'mdxJsxTextElement',
          [],
        );
        const group = $createFootnoteDefinitionGroupNode();
        group.append(footnoteList);
        $getRoot().append(authorList, group);

        const { testLexicalNode } = LexicalFootnoteHTMLVisitor;
        results['author'] = testLexicalNode?.(authorList);
        results['footnote'] = testLexicalNode?.(footnoteList);
      },
      { discrete: true },
    );

    expect(results).toEqual({ author: false, footnote: true });
  });
});
