import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $isListNode,
  $isListItemNode,
  type ListNode,
  ListItemNode,
} from '@lexical/list';
import {
  addComposerChild$,
  addNestedEditorChild$,
  addExportVisitor$,
  addImportVisitor$,
  createActiveEditorSubscription$,
  type LexicalExportVisitor,
  type MdastImportVisitor,
  realmPlugin,
} from '@mdxeditor/editor';
import {
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isParagraphNode,
  $isRootNode,
  ParagraphNode,
  type LexicalEditor,
  type LexicalNode,
  COMMAND_PRIORITY_HIGH,
  DELETE_CHARACTER_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_TAB_COMMAND,
  INDENT_CONTENT_COMMAND,
  OUTDENT_CONTENT_COMMAND,
  $createParagraphNode,
  $getState,
  $setState,
  createState,
} from 'lexical';
import {
  $findMatchingParent,
  $getNearestBlockElementAncestorOrThrow,
  mergeRegister,
} from '@lexical/utils';
import type { List, ListItem, Paragraph, Parent } from 'mdast';

const spread = createState('listSpread', { parse: (value) => value === true });

const isList = (node: Parent | null): node is List => node?.type === 'list';

// A blank line inside a directive can set spread on the surrounding item.
// Only space between its own children belongs to the item.
function hasItemGap(item: ListItem) {
  return (
    item.spread &&
    item.children.some((child, index) => {
      if (index === 0) return false;
      const previous = item.children[index - 1];
      // Markdown always separates paragraphs, even before a tight nested list.
      if (previous.type === 'paragraph' && child.type === 'paragraph')
        return false;
      const end = previous.position?.end.line;
      const start = child.position?.start.line;
      return end === undefined || start === undefined || start > end + 1;
    })
  );
}

// The standard reader has created the list when it reaches the first item.
// Let it handle the items, including checkboxes and nested lists, as usual.
const readFormat: MdastImportVisitor<ListItem> = {
  priority: 1,
  testNode: 'listItem',
  visitNode({ mdastNode, mdastParent, lexicalParent, actions }) {
    if (
      isList(mdastParent) &&
      mdastParent.children[0] === mdastNode &&
      $isListNode(lexicalParent)
    ) {
      if (mdastParent.start != null) lexicalParent.setStart(mdastParent.start);
      if (mdastParent.spread) $setState(lexicalParent, spread, true);
    }
    // Lexical places a nested list in a separate item after its text.
    // Remember the spacing on the text item before that sibling is added.
    if (hasItemGap(mdastNode) && $isListNode(lexicalParent)) {
      const index = lexicalParent.getChildrenSize();
      actions.nextVisitor();
      const item = lexicalParent.getChildAtIndex(index);
      if ($isListItemNode(item)) $setState(item, spread, true);
    } else actions.nextVisitor();
  },
};

// The standard reader flattens paragraphs into list items. A later paragraph
// needs its own node so that the text on both sides cannot merge.
const readParagraph: MdastImportVisitor<Paragraph> = {
  priority: 1,
  testNode: 'paragraph',
  visitNode({ mdastNode, mdastParent, lexicalParent, actions }) {
    if (
      !$isListItemNode(lexicalParent) ||
      mdastParent?.type !== 'listItem' ||
      mdastParent.children[0] === mdastNode
    ) {
      actions.nextVisitor();
      return;
    }
    const paragraph = $createParagraphNode();
    // ListItemNode.append unwraps paragraphs into their inline children.
    lexicalParent.splice(lexicalParent.getChildrenSize(), 0, [paragraph]);
    actions.visitChildren(mdastNode, paragraph);
  },
};

const writeFormat: LexicalExportVisitor<ListNode, List> = {
  priority: 1,
  testLexicalNode: $isListNode,
  visitLexicalNode({ lexicalNode, actions }) {
    const ordered = lexicalNode.getListType() === 'number';
    actions.addAndStepInto('list', {
      ordered,
      start: ordered ? lexicalNode.getStart() : undefined,
      spread: $getState(lexicalNode, spread),
    });
  },
};

const writeItemFormat: LexicalExportVisitor<ListItemNode, ListItem> = {
  priority: 1,
  testLexicalNode: $isListItemNode,
  visitLexicalNode({ lexicalNode, mdastParent, actions }) {
    actions.nextVisitor();
    const item = mdastParent.children.at(-1);
    if (item?.type === 'listItem' && $getState(lexicalNode, spread))
      item.spread = true;
  },
};

// The first paragraph is inline text in the item. Later ones have their own nodes.
function selectedItem() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
  const anchor = selection.anchor.getNode();
  // Between two blocks the caret belongs to the editor itself.
  if ($isRootNode(anchor)) return;
  const block = $getNearestBlockElementAncestorOrThrow(anchor);
  const item = $isParagraphNode(block) ? block.getParent() : block;
  if (!$isListItemNode(item)) return;
  const first = $isParagraphNode(block)
    ? block.getNextSibling()
    : item.getChildren().find($isParagraphNode);
  if (!first && block.is(item)) return;
  return { selection, block, item, first };
}

// ListItemNode.append unwraps paragraphs. Split the text with Lexical and
// move the later blocks intact so that they keep their paragraph boundaries.
function splitItem() {
  const context = selectedItem();
  if (!context) return false;
  const { selection, block, item, first } = context;
  const rest = first ? [first, ...first.getNextSiblings()] : [];
  for (const node of rest) node.remove();
  const right = selection.insertParagraph();
  if (!right) {
    item.splice(item.getChildrenSize(), 0, rest);
    return false;
  }
  const next = $isListItemNode(right)
    ? right
    : item.insertNewAfter(selection, false);
  if (!right.is(next)) {
    next.append(...right.getChildren());
    right.remove();
  }
  if (next.isEmpty() && rest.length > 0) {
    // The new item needs a place for typing before the paragraphs that moved.
    next.splice(0, 0, [$createParagraphNode()]);
    // History ignores a split if it sees just one unchanged text node.
    // Include the text on both sides of the new bullet.
    block.getLastDescendant()?.markDirty();
    if ($isParagraphNode(first)) first.getFirstDescendant()?.markDirty();
  }
  next.selectStart();
  next.splice(next.getChildrenSize(), 0, rest);
  return true;
}

function joinParagraph(backward: boolean) {
  const context = backward && selectedItem();
  if (!context || context.selection.anchor.offset !== 0) return false;
  const { selection, block: paragraph } = context;
  const anchor = selection.anchor.getNode();
  if (
    !$isParagraphNode(paragraph) ||
    !(anchor.is(paragraph) || anchor.is(paragraph.getFirstDescendant()))
  )
    return false;
  const previous = paragraph.getPreviousSibling();
  if (!previous || (!previous.isInline() && !$isParagraphNode(previous)))
    return false;
  if ($isParagraphNode(previous)) {
    previous.selectEnd();
    previous.append(...paragraph.getChildren());
  } else {
    paragraph.selectPrevious();
    for (const child of paragraph.getChildren()) paragraph.insertBefore(child);
  }
  paragraph.remove();
  return true;
}

function indentItem(by: number) {
  const context = selectedItem();
  if (!context) return false;
  const { item } = context;
  item.setIndent(Math.max(0, item.getIndent() + by));
  return true;
}

// Joining two items leaves the caret at the end of the earlier paragraph.
// Keep it with the incoming text so the next Backspace removes the break.
function followsCaret(child: LexicalNode) {
  const previous = child.getPreviousSibling();
  const selection = $getSelection();
  if (
    !$isParagraphNode(previous) ||
    !$isRangeSelection(selection) ||
    !selection.isCollapsed()
  )
    return false;
  const end = previous.getLastDescendant();
  return (
    end?.is(selection.anchor.getNode()) &&
    selection.anchor.offset === end.getTextContentSize()
  );
}

function listKeys(editor: LexicalEditor) {
  return mergeRegister(
    editor.registerCommand(
      INSERT_PARAGRAPH_COMMAND,
      () => {
        const selection = $getSelection();
        if (
          !$isRangeSelection(selection) ||
          selection.isCollapsed() ||
          !$findMatchingParent(selection.anchor.getNode(), $isListItemNode)
        )
          return splitItem();
        // Removing a range can move the caret into another item or out of the list.
        selection.removeText();
        if (!splitItem()) selection.insertParagraph();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      DELETE_CHARACTER_COMMAND,
      joinParagraph,
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      KEY_TAB_COMMAND,
      (event) => {
        if (!selectedItem()) return false;
        event.preventDefault();
        return editor.dispatchCommand(
          event.shiftKey ? OUTDENT_CONTENT_COMMAND : INDENT_CONTENT_COMMAND,
          undefined,
        );
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      INDENT_CONTENT_COMMAND,
      () => indentItem(1),
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      OUTDENT_CONTENT_COMMAND,
      () => indentItem(-1),
      COMMAND_PRIORITY_HIGH,
    ),
  );
}

// Registering a transform marks existing nodes dirty. Doing that on each focus
// change would give Undo an extra step when the author enters a nested editor.
function registerTransforms(editor: LexicalEditor) {
  return mergeRegister(
    // Removing a list or its first bullet moves its children into a paragraph.
    // Lift all following blocks together so that a code block keeps its place.
    editor.registerNodeTransform(ParagraphNode, (node) => {
      const children = node.getChildren();
      const nested = children.find($isParagraphNode);
      if (!nested) return;
      // Other fields can hold nested paragraphs too. Only lift paragraphs
      // that belonged to a list item before this edit.
      const fromItem = editor
        .getEditorState()
        .read(() =>
          $isListItemNode($getNodeByKey(nested.getKey())?.getParent()),
        );
      if (!fromItem) return;
      let last: LexicalNode = node;
      for (const child of children.slice(
        children.findIndex((child) => !child.isInline()),
      )) {
        last.insertAfter(child);
        last = child;
      }
    }),
    // A joined bullet leaves its text after the preceding paragraph. Give that
    // text a paragraph so the next Backspace joins it at the right boundary.
    editor.registerNodeTransform(ListItemNode, (item) => {
      let hasParagraph = false;
      let run: ParagraphNode | undefined;
      for (const child of item.getChildren()) {
        if (!child.isInline()) {
          hasParagraph ||= $isParagraphNode(child);
          run = undefined;
        } else if (hasParagraph) {
          const moveCaret = !run && followsCaret(child);
          if (!run) {
            run = $createParagraphNode();
            child.insertBefore(run);
          }
          run.append(child);
          if (moveCaret) run.selectStart();
        }
      }
    }),
  );
}

function ListTransforms() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => registerTransforms(editor), [editor]);
  return null;
}

export const listFormattingPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [createActiveEditorSubscription$]: listKeys,
      [addComposerChild$]: ListTransforms,
      [addNestedEditorChild$]: ListTransforms,
      [addImportVisitor$]: [readFormat, readParagraph],
      [addExportVisitor$]: [writeFormat, writeItemFormat],
    });
  },
});
