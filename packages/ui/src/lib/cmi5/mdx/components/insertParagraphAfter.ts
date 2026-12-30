import {
  $createParagraphNode,
  type LexicalNode,
  type LexicalEditor,
} from 'lexical';

export interface BlockPosition {
  parentEditor: LexicalEditor;
  lexicalNode: LexicalNode;
}

/** Insert a paragraph after the block and put the cursor in it. */
export function insertParagraphAfter({
  parentEditor,
  lexicalNode,
}: BlockPosition) {
  parentEditor.update(() => {
    if (!lexicalNode.isAttached()) return;
    const paragraph = $createParagraphNode();
    lexicalNode.insertAfter(paragraph);
    paragraph.selectEnd();
  });
}
