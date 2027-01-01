import {
  $isFrontmatterNode,
  NESTED_EDITOR_UPDATED_COMMAND,
} from '@mdxeditor/editor';
import {
  $copyNode,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  $isParagraphNode,
  $onUpdate,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import {
  flushPendingFields,
  removeBlock,
  insertParagraphAfter,
} from '@rapid-cmi5/ui';
import { describeBlock } from '../properties/blockInfo';

const tracked = new Set(['quiz', 'scenario', 'consoles', 'ctf', 'codeRunner']);

/** Layouts carry the complete directive tree, even for currently hidden tabs. */
function containsIdentity(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (
    'name' in value &&
    typeof value.name === 'string' &&
    (tracked.has(value.name) || value.name === 'id')
  )
    return true;
  // Download identifiers are stored in the JSON body of the directive.
  if (
    'name' in value &&
    value.name === 'download' &&
    'children' in value &&
    Array.isArray(value.children)
  ) {
    for (const child of value.children) {
      if (child.type !== 'code' || typeof child.value !== 'string') continue;
      try {
        if (containsIdentity(JSON.parse(child.value))) return true;
      } catch {
        return true;
      }
    }
  }
  // A YouTube id identifies the film. It is shared by every embedding of it.
  if (
    'name' in value &&
    value.name === 'youtube' &&
    'attributes' in value &&
    value.attributes &&
    typeof value.attributes === 'object'
  ) {
    const { attributes, ...rest } = value;
    return (
      containsIdentity(rest) ||
      Object.entries(attributes).some(
        ([key, child]) => key !== 'id' && containsIdentity({ [key]: child }),
      )
    );
  }
  return Object.entries(value).some(
    ([key, child]) =>
      (['id', 'rc5id', 'uuid'].includes(key) && Boolean(child)) ||
      containsIdentity(child),
  );
}

function canDuplicate(node: LexicalNode): boolean {
  return (
    !containsIdentity(node.exportJSON()) &&
    (!$isElementNode(node) || node.getChildren().every(canDuplicate))
  );
}

function copyTree(node: LexicalNode): LexicalNode {
  const copy = $copyNode(node);
  if ($isElementNode(copy) && $isElementNode(node))
    copy.append(...node.getChildren().map(copyTree));
  return copy;
}

export function blockDetails(editor: LexicalEditor, key: string) {
  return editor.getEditorState().read(() => {
    const node = $getNodeByKey(key);
    if (!node || node.getParent() !== $getRoot()) return;
    const { name } = describeBlock(node);
    const previous = node.getPreviousSibling();
    return {
      name,
      index: node.getIndexWithinParent(),
      // The header of the slide stays above every block.
      first: !previous || $isFrontmatterNode(previous),
      last: !node.getNextSibling(),
      duplicate: canDuplicate(node),
      empty:
        $isParagraphNode(node) &&
        node.isEmpty() &&
        $getRoot().getChildrenSize() === 1,
    };
  });
}

export type BlockAction = 'up' | 'down' | 'duplicate' | 'delete' | 'paragraph';

export function changeBlock(
  editor: LexicalEditor,
  key: string,
  action: BlockAction,
  remove?: () => void,
  index?: number,
) {
  if (!editor.isEditable() || !editor.getRootElement()?.isConnected) return;
  flushPendingFields(editor);
  const current = blockDetails(editor, key);
  if (!current || (index !== undefined && current.index !== index)) return;
  // A table inside a callout must finish its own update before notifying the outer field.
  if (action === 'delete' && remove) {
    if (editor.getElementByKey(key)) remove();
    return;
  }
  editor.update(() => {
    const node = $getNodeByKey(key);
    if (
      !node ||
      node.getParent() !== $getRoot() ||
      (index !== undefined && node.getIndexWithinParent() !== index)
    )
      return;
    const position = { parentEditor: editor, lexicalNode: node };
    if (action === 'delete') {
      if (
        $isParagraphNode(node) &&
        node.isEmpty() &&
        $getRoot().getChildrenSize() === 1
      )
        return;
      removeBlock(position);
      return;
    }
    if (action === 'paragraph') {
      insertParagraphAfter(position);
      return;
    }
    let target = node;
    if (action === 'duplicate') {
      if (!canDuplicate(node)) return;
      target = copyTree(node);
      node.insertAfter(target);
    } else if (action === 'up') node.getPreviousSibling()?.insertBefore(node);
    else node.getNextSibling()?.insertAfter(node);
    if ($isElementNode(target)) target.selectEnd();
    else target.selectNext(0, 0);
    $onUpdate(() => editor.getRootElement()?.focus({ preventScroll: true }));
  }, blockUpdate(editor));
}

export function blockUpdate(editor: LexicalEditor) {
  return {
    tag: HISTORY_PUSH_TAG,
    onUpdate: () => {
      // The grip lives outside the field, so no blur passes the change to the slide.
      if (editor._parentEditor)
        editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
    },
  };
}
