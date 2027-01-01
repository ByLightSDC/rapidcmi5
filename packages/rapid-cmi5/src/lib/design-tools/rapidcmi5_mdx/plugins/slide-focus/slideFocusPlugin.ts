import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import type { Realm } from '@mdxeditor/gurx';
import { tableCellSelection$ } from '@rapid-cmi5/ui';
import {
  $isFrontmatterNode,
  activeEditor$,
  addComposerChild$,
  addNestedEditorChild$,
  createRootEditorSubscription$,
  currentSelection$,
  inFocus$,
  realmPlugin,
  useRealm,
} from '@mdxeditor/editor';
import {
  $addUpdateTag,
  $createRangeSelectionFromDom,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isDecoratorNode,
  $isElementNode,
  $isNodeSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  KEY_DOWN_COMMAND,
  EditorState,
  LexicalEditor,
  NodeSelection,
  PointType,
  RangeSelection,
  SKIP_DOM_SELECTION_TAG,
  SELECTION_CHANGE_COMMAND,
} from 'lexical';

/**
 * Calls back when the selection of the slide changes while the focus is
 * somewhere else.
 */
export const onSelectionWithoutFocus = (
  rootEditor: LexicalEditor,
  callback: () => void,
) =>
  rootEditor.registerCommand(
    SELECTION_CHANGE_COMMAND,
    () => {
      if (!rootEditor.getRootElement()?.contains(document.activeElement)) {
        callback();
      }
      return false;
    },
    COMMAND_PRIORITY_CRITICAL,
  );

const overlay = (target: EventTarget | null) =>
  target instanceof Element
    ? target.closest(
        '.MuiModal-root, [role="dialog"], [role="menu"], [role="listbox"]',
      )
    : null;

// Saving can rewrite the header and reimport the slide with all new keys.
// Count only body blocks because the header itself can disappear.
const $body = () =>
  $getRoot()
    .getChildren()
    .filter((node) => !$isFrontmatterNode(node));

function $reloadedNode(state: EditorState, point: PointType) {
  const saved = state.read(() => {
    const node = point.getNode();
    const block = node.getTopLevelElement();
    if (!$isElementNode(block)) return;
    const blocks = $body();
    return {
      keys: blocks.map((item) => item.getKey()),
      index: blocks.indexOf(block),
      type: block.getType(),
      text: block.getTextContent(),
      child: $isTextNode(node)
        ? block.getAllTextNodes().indexOf(node)
        : undefined,
    };
  });
  // Removing a single block must not move the caret into its neighbour.
  if (!saved || saved.keys.some((key) => $getNodeByKey(key))) return;
  const block = $body()[saved.index];
  if (
    !$isElementNode(block) ||
    block.getType() !== saved.type ||
    block.getTextContent() !== saved.text
  )
    return;
  return saved.child === undefined
    ? block
    : block.getAllTextNodes()[saved.child];
}

function $restore(
  selection: RangeSelection | NodeSelection,
  state: EditorState,
) {
  if ($isRangeSelection(selection)) {
    for (const point of [selection.anchor, selection.focus]) {
      const node = $getNodeByKey(point.key) ?? $reloadedNode(state, point);
      if (!node) return;
      point.key = node.getKey();
      if (point.type === 'text' && $isTextNode(node)) {
        point.offset = Math.min(point.offset, node.getTextContentSize());
      } else if (point.type === 'element' && $isElementNode(node)) {
        point.offset = Math.min(point.offset, node.getChildrenSize());
      } else return;
    }
  } else if (!selection.getNodes().length) return;
  $setSelection(selection);
}

// A dialog takes the page selection when its field gains focus. Remember it
// only for the return trip to the same editor, including through nested menus.
export function restoreSelectionOnFocus(editor: LexicalEditor) {
  let cancel: (() => void) | undefined;
  const leave = (event: FocusEvent) => {
    const root = editor.getRootElement();
    const dialog = overlay(event.relatedTarget);
    if (cancel || !root || event.target !== root || !dialog) return;
    const doc = root.ownerDocument;
    const state = editor.getEditorState();
    const current = state.read($getSelection);
    const selection = state.read(
      () => {
        const page = doc.getSelection();
        // The last selectionchange can still be waiting when a shortcut opens a dialog.
        if ($isRangeSelection(current) && page?.rangeCount) {
          const live = $createRangeSelectionFromDom(page, editor);
          if (live && !current.is(live)) return live;
        }
        return current?.clone();
      },
      { editor },
    );
    if (!$isRangeSelection(selection) && !$isNodeSelection(selection)) return;
    const viewport = root.closest('.mdxeditor-diff-source-wrapper');
    const top = viewport?.scrollTop;
    const slide = () =>
      root.closest('[data-slide-mark]')?.getAttribute('data-slide-mark');
    const mark = slide();
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const observer = new MutationObserver(() => {
      if (
        !dialog.isConnected &&
        doc.activeElement !== root &&
        !overlay(doc.activeElement)
      )
        clear();
    });
    const clear = () => {
      controller.abort();
      observer.disconnect();
      cancel = undefined;
    };
    cancel = clear;
    observer.observe(doc.body, { childList: true });
    root.addEventListener('mousedown', clear, options);
    let tabbing = false;
    doc.addEventListener(
      'keydown',
      (key) => {
        tabbing = key.key === 'Tab';
      },
      options,
    );
    doc.addEventListener(
      'keyup',
      () => {
        tabbing = false;
      },
      options,
    );
    doc.addEventListener(
      'focus',
      ({ target }) => {
        if (overlay(target)) return;
        if (target !== root || tabbing) return clear();
        // A focus trap can return focus briefly while it mounts. Keep the
        // original selection until focus actually settles on the slide.
        queueMicrotask(() => {
          if (controller.signal.aborted || overlay(doc.activeElement)) return;
          clear();
          if (
            doc.activeElement !== root ||
            editor.getRootElement() !== root ||
            mark !== slide()
          )
            return;
          // A command such as the slash menu can move the editor selection
          // while the dialog has focus. Its new position takes precedence.
          const moved = editor.getEditorState().read(() => {
            const next = $getSelection();
            if (
              $isRangeSelection(selection) &&
              !$getNodeByKey(selection.anchor.key)
            )
              return false;
            // A late selectionchange can simply catch up with the page range.
            return next && !next.is(current) && !next.is(selection);
          });
          if (moved) return;
          // Native focus scrolls to the start of the editable area. Restore
          // its viewport before Lexical reveals an offscreen caret.
          if (viewport && top !== undefined) viewport.scrollTop = top;
          editor.update(() => $restore(selection, state), { discrete: true });
        });
      },
      options,
    );
  };
  return editor.registerRootListener((root, previous) => {
    cancel?.();
    previous?.removeEventListener('blur', leave);
    root?.addEventListener('blur', leave);
  });
}

function protectSelectedBlock(editor: LexicalEditor) {
  // Chromium can recreate a caret on the first line at the next keydown.
  // A selected block has no text insertion point there.
  const beforeInput = (event: InputEvent) => {
    if (
      event.target === editor.getRootElement() &&
      event.inputType === 'insertText' &&
      editor.getEditorState().read(() => $isNodeSelection($getSelection()))
    )
      event.preventDefault();
  };
  return editor.registerRootListener((root, previous) => {
    previous?.removeEventListener('beforeinput', beforeInput, true);
    root?.addEventListener('beforeinput', beforeInput, true);
  });
}

/** Selects a range of the page. Text typed there looks like the text around it. */
function $selectWithFormat(range: RangeSelection) {
  const node = range.anchor.getNode();
  if ($isTextNode(node)) {
    range.setFormat(node.getFormat());
    range.setStyle(node.getStyle());
  } else if ($isParagraphNode(node) && node.isEmpty()) {
    range.setFormat(node.getTextFormat());
    range.setStyle(node.getTextStyle());
  }
  $setSelection(range);
}

// A click or End can move the browser caret before selectionchange reaches
// Lexical. Every key uses the current range. Otherwise letters take the format
// of the text that was selected before, and Backspace deletes that text.
function followPageSelection(editor: LexicalEditor, realm: Realm) {
  return editor.registerCommand(
    KEY_DOWN_COMMAND,
    (event, source) => {
      if (
        source !== editor ||
        event.target !== editor.getRootElement() ||
        event.isComposing ||
        !editor.isEditable()
      )
        return false;
      const current = $getSelection();
      const page = editor.getRootElement()?.ownerDocument.getSelection();
      if (!page?.rangeCount) return false;
      // A whole block stays selected in Lexical even when Find selects text
      // or the browser moves the caret with a navigation key.
      if ($isNodeSelection(current)) {
        if (!page.isCollapsed || /^(End|Home|Page(Up|Down))$/.test(event.key)) {
          const live = $createRangeSelectionFromDom(page, editor);
          if (live) {
            $addUpdateTag(SKIP_DOM_SELECTION_TAG);
            $setSelection(live);
          }
        }
        return false;
      }
      if (!$isRangeSelection(current)) return false;
      const live = $createRangeSelectionFromDom(page, editor);
      if (!live) return false;
      const moved =
        !current.anchor.is(live.anchor) || !current.focus.is(live.focus);
      if (moved) {
        $selectWithFormat(live);
        // Finish the pending click while the caret is still on the text.
        // Otherwise Lexical can apply it to the fallback caret after selecting a block.
        if (event.key === 'ArrowRight')
          editor
            .getRootElement()
            ?.ownerDocument.dispatchEvent(new Event('selectionchange'));
      }
      // The caret can already be correct in a nested field while the link
      // shortcut is still bound to the editor the author just left.
      if (
        event.key === 'k' &&
        (event.ctrlKey || event.metaKey) &&
        realm.getValue(activeEditor$) !== editor
      ) {
        realm.pub(activeEditor$, editor);
        realm.pub(currentSelection$, moved ? live : current);
      }
      return false;
    },
    COMMAND_PRIORITY_CRITICAL,
  );
}

// A quick click ends before selectionchange tells Lexical where the caret is. While
// a whole block is selected, Lexical then clears its selection and the caret.
function followClick(editor: LexicalEditor) {
  return editor.registerCommand(
    CLICK_COMMAND,
    ({ target }, source) => {
      if (
        source !== editor ||
        !editor.isEditable() ||
        !(target instanceof Node)
      )
        return false;
      const node = $getNearestNodeFromDOMNode(target);
      // Clicking the caret in an empty paragraph produces no selection change.
      // Finish the click now so the first letter stays with the rest of the word.
      if ($isParagraphNode(node) && node.isEmpty())
        target.ownerDocument?.dispatchEvent(new Event('selectionchange'));
      if (!$isNodeSelection($getSelection()) || $isDecoratorNode(node))
        return false;
      const page =
        editor.getRootElement()?.ownerDocument.getSelection() ?? null;
      const live = $createRangeSelectionFromDom(page, editor);
      if (live) $selectWithFormat(live);
      return false;
    },
    COMMAND_PRIORITY_CRITICAL,
  );
}

// The page has no caret while a whole block is selected, so a click with Shift
// would select from the start of the slide. It selects from that block instead.
function extendFromBlock(editor: LexicalEditor) {
  const start = (event: MouseEvent) => {
    const { target } = event;
    if (
      !event.shiftKey ||
      event.button !== 0 ||
      !editor.isEditable() ||
      !(target instanceof Node)
    )
      return;
    const key = editor.read(() => {
      const selection = $getSelection();
      return $isNodeSelection(selection) &&
        !$isDecoratorNode($getNearestNodeFromDOMNode(target))
        ? selection.getNodes()[0]?.getKey()
        : undefined;
    });
    const block = key ? editor.getElementByKey(key) : null;
    const parent = block?.parentNode;
    const page = block?.ownerDocument.getSelection();
    if (!block || !parent || !page) return;
    const index = Array.from<Node>(parent.childNodes).indexOf(block);
    const isBefore =
      block.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_PRECEDING;
    // The block itself belongs to the selection in both directions.
    const offset = isBefore ? index + 1 : index;
    page.collapse(parent, offset);
    // The browser moves this start into the text beside the block.
    block.ownerDocument.addEventListener(
      'mouseup',
      () => {
        if (parent.isConnected && page.focusNode)
          page.setBaseAndExtent(
            parent,
            offset,
            page.focusNode,
            page.focusOffset,
          );
      },
      { capture: true, once: true },
    );
  };
  return editor.registerRootListener((root, previous) => {
    previous?.removeEventListener('mousedown', start, true);
    root?.addEventListener('mousedown', start, true);
  });
}

// Waiting for the active editor would miss the first key after a click
// into a nested editor when selectionchange is still pending.
function PageSelection() {
  const [editor] = useLexicalComposerContext();
  const realm = useRealm();
  useEffect(() => restoreSelectionOnFocus(editor), [editor]);
  useEffect(() => protectSelectedBlock(editor), [editor]);
  useEffect(() => followPageSelection(editor, realm), [editor, realm]);
  useEffect(() => followClick(editor), [editor]);
  useEffect(() => extendFromBlock(editor), [editor]);
  return null;
}

/**
 * The text editor takes each change of the selection for a focus. The browser
 * reports the change late, and a dialog can have taken the focus back by then.
 * The slide would take the focus with the next text that it is given, and what
 * the author types after that would go to the start of the slide.
 */
export const slideFocusPlugin = realmPlugin({
  init(realm) {
    realm.pub(addComposerChild$, PageSelection);
    realm.pub(addNestedEditorChild$, PageSelection);
    realm.pub(tableCellSelection$, PageSelection);
    // The editor registers its own command first, so this one has the last word.
    realm.pub(createRootEditorSubscription$, (rootEditor) =>
      onSelectionWithoutFocus(rootEditor, () => realm.pub(inFocus$, false)),
    );
  },
});
