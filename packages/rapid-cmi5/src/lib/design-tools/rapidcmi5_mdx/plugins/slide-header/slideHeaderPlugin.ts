import type { Yaml } from 'mdast';
import {
  frontmatterFromMarkdown,
  frontmatterToMarkdown,
} from 'mdast-util-frontmatter';
import { frontmatter } from 'micromark-extension-frontmatter';
import {
  $createFrontmatterNode,
  $isFrontmatterNode,
  addExportVisitor$,
  addImportVisitor$,
  addLexicalNode$,
  addMdastExtension$,
  addSyntaxExtension$,
  addToMarkdownExtension$,
  FrontmatterNode,
  type LexicalExportVisitor,
  type MdastImportVisitor,
  createRootEditorSubscription$,
  muteChange$,
  realmPlugin,
} from '@mdxeditor/editor';
import {
  $createParagraphNode,
  $createRangeSelectionFromDom,
  $getRoot,
  $getSelection,
  $hasUpdateTag,
  $isNodeSelection,
  $isRangeSelection,
  $isRootNode,
  $normalizeSelection__EXPERIMENTAL as $normalizeSelection,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_BACKSPACE_COMMAND,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  LexicalEditor,
  PointType,
  RootNode,
} from 'lexical';

const $getHeader = () => $getRoot().getChildren().find($isFrontmatterNode);

/** Tells whether the point is before the header or on it. */
function $isAtHeader(point: PointType) {
  const node = point.getNode();
  const header = $getHeader();
  return Boolean(
    header &&
      $isRootNode(node) &&
      point.offset <= header.getIndexWithinParent(),
  );
}

function $getPointsAtHeader() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return [];
  return [selection.anchor, selection.focus].filter($isAtHeader);
}

/** Moves the selection to the first place in which the author can write. */
function $leaveHeader() {
  const selection = $getSelection();
  const header = $getHeader();
  if (!header || !$isRangeSelection(selection)) return;
  for (const point of $getPointsAtHeader()) {
    point.set('root', header.getIndexWithinParent() + 1, 'element');
  }
  $normalizeSelection(selection);
}

/**
 * Ctrl+Home takes the caret of the browser before the header. Arrow up can take
 * it into the header or out of the slide, while the keys still go to the slide. The
 * editor does not follow it there and loses the letters.
 */
function leaveHeaderOnPage(editor: LexicalEditor) {
  const leave = () => {
    const root = editor.getRootElement();
    const page = root?.ownerDocument.getSelection();
    if (!root || root.ownerDocument.activeElement !== root) return;
    if (!page?.anchorNode || !page.focusNode) return;
    const key = editor
      .getEditorState()
      // The caret of the page means nothing while a whole block is selected.
      .read(() => !$isNodeSelection($getSelection()) && $getHeader()?.getKey());
    const header = key ? editor.getElementByKey(key) : null;
    if (!header) return;
    const isAtHeader = (node: Node, offset: number) =>
      (node === root && offset === 0) ||
      header.contains(node) ||
      Boolean(
        root.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING,
      );
    const isAnchorThere = isAtHeader(page.anchorNode, page.anchorOffset);
    const isFocusThere = isAtHeader(page.focusNode, page.focusOffset);
    if (!isAnchorThere && !isFocusThere) return;
    page.setBaseAndExtent(
      isAnchorThere ? root : page.anchorNode,
      isAnchorThere ? 0 : page.anchorOffset,
      isFocusThere ? root : page.focusNode,
      isFocusThere ? 0 : page.focusOffset,
    );
    editor.update(
      () => {
        $setSelection($createRangeSelectionFromDom(page, editor));
        $leaveHeader();
      },
      { tag: HISTORY_MERGE_TAG, discrete: true },
    );
  };
  return editor.registerRootListener((root, previous) => {
    // The next key can come before the browser reports where the caret went.
    for (const type of ['selectionchange', 'keydown']) {
      previous?.ownerDocument.removeEventListener(type, leave, true);
      root?.ownerDocument.addEventListener(type, leave, true);
    }
  });
}

/**
 * Keeps the header of a slide first and on its own. It is a block that the author
 * cannot see, and the browser and the editor both take the place before it for
 * a place to write. What stands there would become the start of the slide file,
 * and the old header would turn into text.
 */
export function keepHeaderFirst(
  editor: LexicalEditor,
  isLoading: () => boolean,
) {
  const removePageListener = leaveHeaderOnPage(editor);
  const removeBackspace = editor.registerCommand(
    KEY_BACKSPACE_COMMAND,
    (event) => {
      const selection = $getSelection();
      if (
        !$isRangeSelection(selection) ||
        !selection.isCollapsed() ||
        selection.anchor.offset !== 0
      )
        return false;
      const node = selection.anchor.getNode();
      const block = selection.anchor.type === 'text' ? node.getParent() : node;
      if (!$isFrontmatterNode(block?.getPreviousSibling())) return false;
      event.preventDefault();
      return true;
    },
    COMMAND_PRIORITY_CRITICAL,
  );
  // Undo and a command select in the editor and not on the page.
  const removeListener = editor.registerUpdateListener(({ editorState }) => {
    if (editorState.read($getPointsAtHeader).length > 0) {
      editor.update($leaveHeader, { tag: HISTORY_MERGE_TAG });
    }
  });
  // A change can write or delete at the header before its selection is seen above.
  const removeTransform = editor.registerNodeTransform(RootNode, (root) => {
    let header = $getHeader();
    // Another text, Undo and Redo can come without a header, but no edit takes
    // the header away.
    if (!header && !isLoading() && !$hasUpdateTag(HISTORIC_TAG)) {
      const yaml = editor.getEditorState().read(() => $getHeader()?.getYaml());
      if (yaml !== undefined) header = $createFrontmatterNode(yaml);
    }
    if (!header) return;
    const first = root.getFirstChild();
    if (!first) root.append(header);
    else if (!first.is(header)) first.insertBefore(header);
    if (root.getLastChild()?.is(header)) {
      const paragraph = $createParagraphNode();
      root.append(paragraph);
      if ($getSelection()) paragraph.select();
    }
  });
  return () => {
    removePageListener();
    removeBackspace();
    removeListener();
    removeTransform();
  };
}

// The default frontmatter plugin calls editor.read on every keydown. That
// commits an empty update between letters and ends each typing step.
const readHeader: MdastImportVisitor<Yaml> = {
  testNode: 'yaml',
  visitNode({ mdastNode, actions }) {
    actions.addAndStepInto($createFrontmatterNode(mdastNode.value));
  },
};

const writeHeader: LexicalExportVisitor<FrontmatterNode, Yaml> = {
  testLexicalNode: $isFrontmatterNode,
  visitLexicalNode({ lexicalNode, actions }) {
    actions.addAndStepInto('yaml', { value: lexicalNode.getYaml() });
  },
};

export const slideHeaderPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addMdastExtension$]: frontmatterFromMarkdown('yaml'),
      [addSyntaxExtension$]: frontmatter(),
      [addLexicalNode$]: FrontmatterNode,
      [addImportVisitor$]: readHeader,
      [addExportVisitor$]: writeHeader,
      [addToMarkdownExtension$]: frontmatterToMarkdown('yaml'),
    });
    realm.pub(createRootEditorSubscription$, (editor) =>
      keepHeaderFirst(editor, () => realm.getValue(muteChange$)),
    );
  },
});
