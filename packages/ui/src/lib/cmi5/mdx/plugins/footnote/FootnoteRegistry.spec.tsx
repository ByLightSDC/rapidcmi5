import { GenericHTMLNode } from '@mdxeditor/editor';
import { act, render } from '@testing-library/react';
import {
  $createParagraphNode,
  $getRoot,
  $nodesOfType,
  createEditor,
  LexicalEditor,
} from 'lexical';
import { FootnoteDefinitionGroupNode } from './FootnoteDefinitionGroupNode';
import { FootnoteDefinitionNode } from './FootnoteDefinitionNode';
import { FootnoteReferenceNode } from './FootnoteReferenceNode';
import FootnoteRegistry from './FootnoteRegistry';
import { $createFootnoteReferenceNode } from './methods';

let mockEditor: LexicalEditor;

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
    createDOM() {
      return global.document.createElement(this.__tag);
    }
    updateDOM() {
      return false;
    }
  }
  const publish = jest.fn();
  return {
    Cell: jest.fn(),
    Signal: jest.fn(),
    voidEmitter: jest.fn(),
    usePublisher: () => publish,
    useCellValues: () => [mockEditor],
    GenericHTMLNode,
    $createGenericHTMLNode: (tag: string) => new GenericHTMLNode(tag),
  };
});
jest.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [mockEditor],
}));
jest.mock('react-redux', () => ({ useSelector: () => ({ type: '' }) }));
jest.mock('../../../../redux/commonAppReducer', () => ({
  ...jest.requireActual('../../../../redux/commonAppReducer'),
  modal: jest.fn(),
}));

const update = (fn: () => void) =>
  act(async () => mockEditor.update(fn, { discrete: true }));
const definitionLabels = () =>
  mockEditor.read(() =>
    $nodesOfType(FootnoteDefinitionNode).map((node) => node.getLabel()),
  );
const removeFirstReference = () =>
  update(() => $nodesOfType(FootnoteReferenceNode)[0].remove());

describe('FootnoteRegistry', () => {
  it('keeps a definition until its last reference is removed', async () => {
    mockEditor = createEditor({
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
    mockEditor.setRootElement(document.createElement('div'));
    render(<FootnoteRegistry />);

    const addReference = () =>
      $getRoot().append(
        $createParagraphNode().append(
          $createFootnoteReferenceNode({ label: 'a' }),
        ),
      );
    await update(addReference);
    await update(addReference);
    expect(definitionLabels()).toEqual(['a']);

    await removeFirstReference();
    expect(definitionLabels()).toEqual(['a']);

    await removeFirstReference();
    expect(definitionLabels()).toEqual([]);
  });
});
