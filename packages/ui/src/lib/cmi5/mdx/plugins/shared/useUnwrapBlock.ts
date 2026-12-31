import {
  $isDirectiveNode,
  activeEditor$,
  codeBlockEditorDescriptors$,
  directiveDescriptors$,
  importVisitors$,
  jsxComponentDescriptors$,
  NESTED_EDITOR_UPDATED_COMMAND,
  rootEditor$,
  usedLexicalNodes$,
} from '@mdxeditor/editor';
import { Realm, useRealm } from '@mdxeditor/gurx';
import {
  $copyNode,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $isElementNode,
  $setSelection,
  CAN_UNDO_COMMAND,
  createEditor,
  getNearestEditorFromDOMNode,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  LexicalEditor,
  LexicalNode,
  SKIP_DOM_SELECTION_TAG,
} from 'lexical';
import * as Mdast from 'mdast';
import { useCallback } from 'react';
import { useToaster } from '../../../../utility/useToaster';
import { focusAfterRemoval, lastTextField } from '../../components/removeBlock';
import { whileLeaving } from '../history/steps';
import { importMdastTreeToLexical } from '../../util/importMarkdownToLexical';

const unreadableMessage =
  'The content of this block cannot be read here, so nothing was changed. ' +
  'To change it, open the source view with Edit Markdown.';

/**
 * Takes the cursor out of the fields inside the blocks of a slide. A field that
 * disappears with the cursor in it writes to the history of the slide in the
 * middle of the change that removes it.
 * @param rootEditor The editor of the slide
 */
export function leaveFields(rootEditor: LexicalEditor) {
  const root = rootEditor.getRootElement();
  root?.querySelectorAll('[contenteditable]').forEach((element) => {
    const field = getNearestEditorFromDOMNode(element);
    if (!field || field === rootEditor) return;
    field.update(() => $setSelection(null), {
      discrete: true,
      tag: HISTORIC_TAG,
    });
  });
  // The field passes on what the author typed when it loses the focus. With a
  // selection left in the field around it, that would return the focus.
  const focused = document.activeElement;
  if (
    focused instanceof HTMLElement &&
    focused !== root &&
    root?.contains(focused)
  ) {
    focused.blur();
  }
}

/**
 * Replaces a node, so that Undo brings the whole slide back, also when the node
 * is inside another block.
 * @param realm The realm of the document
 * @param rootEditor The editor of the slide
 * @param parentEditor The editor that holds the node
 * @param key The key of the node
 * @param $readContent Creates the nodes to put in its place
 * @param $changeSlide A change to the slide that belongs to the same step
 */
function replaceNode(
  realm: Realm,
  rootEditor: LexicalEditor,
  parentEditor: LexicalEditor,
  key: string,
  $readContent: () => LexicalNode[],
  $changeSlide?: () => void,
) {
  const $replace = () => {
    const node = $getNodeByKey(key);
    if (!node) return;
    const content = $readContent();
    content.forEach((child) => node.insertBefore(child));
    // Without content the cursor goes to the block before, as for other blocks.
    const last = content.at(-1) ?? node.getPreviousSibling();
    if (last) last.selectEnd();
    else node.selectNext();
    node.remove();
  };

  if (parentEditor === rootEditor) {
    // Undo returns to what was selected last, which can be a field of a block.
    // With the cursor in the slide it returns to the slide. The page keeps its
    // own cursor, which could otherwise enter a field of the next block.
    rootEditor.update(() => $getNodeByKey(key)?.selectNext(), {
      discrete: true,
      tag: SKIP_DOM_SELECTION_TAG,
    });
    rootEditor.update(
      () => {
        $replace();
        $changeSlide?.();
      },
      { discrete: true },
    );
  } else {
    // A block inside another one reaches the slide with this command. The first
    // one passes on what the author typed, which Undo then brings back as well.
    const passToSlide = () =>
      parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
    whileLeaving(parentEditor, passToSlide);
    // The slide records the step, so the editor of the outer block does not.
    whileLeaving(parentEditor, () => {
      parentEditor.update(
        () => {
          $replace();
          // This editor is about to be replaced by one with the new content.
          $setSelection(null);
        },
        { discrete: true, tag: HISTORIC_TAG },
      );
      passToSlide();
    });
    const element = parentEditor.getRootElement();
    rootEditor.update(
      () => {
        // The fields of a block read its content only when they appear. With a
        // new key they appear again, now and when Undo returns to the old key.
        const outer = element && $getNearestNodeFromDOMNode(element);
        outer?.replace($copyNode(outer));
        $changeSlide?.();
      },
      { discrete: true, tag: HISTORY_MERGE_TAG },
    );
  }

  returnUndoTo(realm, rootEditor);
}

/** Replacing a block can remove the field that the Undo button listens to. */
export function returnUndoTo(realm: Realm, editor: LexicalEditor) {
  realm.getValue(activeEditor$)?.dispatchCommand(CAN_UNDO_COMMAND, true);
  realm.pub(activeEditor$, editor);
}

/**
 * Returns a function that puts the content of a directive in its place. When
 * the editor cannot read the content, the slide stays as it is and the author is
 * told so.
 * @param options.lexicalNode The directive to take apart
 * @param options.parentEditor The editor that holds the directive
 * @param options.block Whether the directive holds blocks or text in a sentence
 * @returns A function that takes an optional change to the slide, such as its
 * front matter, for the same step. It returns whether the content could be read
 */
export function useUnwrapBlock({
  lexicalNode,
  parentEditor,
  block,
}: {
  lexicalNode: LexicalNode;
  parentEditor: LexicalEditor;
  block: boolean;
}): ($changeSlide?: () => void, action?: 'unwrap' | 'delete') => boolean {
  const realm = useRealm();
  const displayToaster = useToaster();

  return useCallback(
    ($changeSlide, action = 'unwrap') => {
      const rootEditor = realm.getValue(rootEditor$);
      if (!rootEditor) return false;

      const key = lexicalNode.getKey();
      if (action === 'delete') {
        leaveFields(rootEditor);
        const previous = parentEditor.read(() =>
          $getNodeByKey(key)?.getPreviousSibling(),
        );
        replaceNode(
          realm,
          rootEditor,
          parentEditor,
          key,
          () => [],
          $changeSlide,
        );
        // The menu that had the focus went away with the block. The fields around
        // a block inside another one appear again and have no cursor yet.
        if (parentEditor === rootEditor) {
          const field = previous && lastTextField(rootEditor, previous);
          focusAfterRemoval(rootEditor, field);
          // The block went away before the slide had the focus, so its cursor is
          // not on the page yet.
          if (!field) rootEditor.focus();
        }
        return true;
      }
      // The node may hold newer text than the one this component last rendered.
      const getContent = () =>
        parentEditor.getEditorState().read(() => {
          const node = $getNodeByKey(key);
          return $isDirectiveNode(node) ? node.getMdastNode().children : [];
        });

      const $readContent = (content: Mdast.Node[]) => {
        const nodes: LexicalNode[] = [];
        importMdastTreeToLexical({
          root: { append: (node) => nodes.push(node), getType: () => 'root' },
          mdastRoot: {
            type: 'root',
            children:
              block && content.length > 0
                ? (content as Mdast.RootContent[])
                : [
                    {
                      type: 'paragraph',
                      children: content as Mdast.PhrasingContent[],
                    },
                  ],
          },
          visitors: realm.getValue(importVisitors$),
          directiveDescriptors: realm.getValue(directiveDescriptors$),
          codeBlockEditorDescriptors: realm.getValue(
            codeBlockEditorDescriptors$,
          ),
          jsxComponentDescriptors: realm.getValue(jsxComponentDescriptors$),
        });
        return block
          ? nodes
          : nodes.flatMap((node) =>
              $isElementNode(node) ? node.getChildren() : [node],
            );
      };

      // A failed update of the slide would leave a step in its history, so the
      // content is read in an editor of its own first.
      let readable = true;
      createEditor({ nodes: realm.getValue(usedLexicalNodes$) }).update(
        () => {
          try {
            $readContent(getContent());
          } catch (error) {
            console.error('The content of a block cannot be read.', error);
            readable = false;
          }
        },
        { discrete: true },
      );
      if (!readable) {
        displayToaster({ message: unreadableMessage, severity: 'warning' });
        return false;
      }

      leaveFields(rootEditor);
      const content = getContent();
      replaceNode(
        realm,
        rootEditor,
        parentEditor,
        key,
        () => $readContent(content),
        $changeSlide,
      );
      return true;
    },
    [block, displayToaster, lexicalNode, parentEditor, realm],
  );
}
