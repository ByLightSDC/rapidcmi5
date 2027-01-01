import { codeSearchLabels } from './vars';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { lintKeymap } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, Transaction } from '@codemirror/state';
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
} from '@codemirror/view';
import type { HistoryState } from '@lexical/history';
import {
  $isCodeBlockNode,
  NESTED_EDITOR_UPDATED_COMMAND,
  type CodeBlockNode,
  useCodeBlockEditorContext,
} from '@mdxeditor/editor';
import {
  $getNodeByKey,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  REDO_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  UNDO_COMMAND,
} from 'lexical';
import { useEffect } from 'react';
import { passToSlide } from '../shared/passToSlide';

// CodeMirror's basic setup installs a separate history and its own keyboard
// shortcuts. Keep its editing tools and let Lexical own the changes.
export const codeTools = [
  codeSearchLabels,
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  foldGutter(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  bracketMatching(),
  closeBrackets(),
  autocompletion(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  keymap.of([
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...foldKeymap,
    ...completionKeymap,
    ...lintKeymap,
    indentWithTab,
  ]),
];

// The same whitespace can border both ends of an edit. Remember the actual
// caret on each node version while Lexical keeps it in the history.
const carets = new WeakMap<CodeBlockNode, number>();

export function restoreCode(view: EditorView, node: CodeBlockNode) {
  const code = node.getCode();
  if (view.state.doc.toString() === code) return;
  const caret = carets.get(node) ?? view.state.selection.main.head;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: code },
    selection: { anchor: Math.min(caret, code.length) },
    scrollIntoView: true,
    annotations: Transaction.remote.of(true),
  });
}

// Lexical keeps the same host element when the two views replace each other.
// Keep the previous fence in this editor only, outside the saved diagram.
const previousLanguages = new WeakMap<HTMLElement, string>();
const pendingFocus = new WeakSet<CodeBlockNode>();

export function useCodeBlock() {
  const block = useCodeBlockEditorContext();
  const { parentEditor, lexicalNode } = block;
  useEffect(() => {
    if (!pendingFocus.delete(lexicalNode)) return;
    const host = parentEditor.getElementByKey(lexicalNode.getKey());
    host?.querySelector<HTMLElement>('input, button')?.focus();
  }, [parentEditor, lexicalNode]);

  const changeLanguage = (language: string) => {
    const current = lexicalNode.getLanguage();
    const host = parentEditor.getElementByKey(lexicalNode.getKey());
    if (host && language === 'mermaid') previousLanguages.set(host, current);
    if (host && current === 'mermaid')
      language = previousLanguages.get(host) || language;

    parentEditor.update(
      () => {
        lexicalNode.setLanguage(language);
        if (language === 'mermaid' || current === 'mermaid')
          pendingFocus.add(lexicalNode.getLatest());
      },
      {
        tag: HISTORY_PUSH_TAG,
        // A tab needs the change as a step of its own, even before it gets the cursor.
        onUpdate: () =>
          parentEditor.dispatchCommand(
            NESTED_EDITOR_UPDATED_COMMAND,
            undefined,
          ),
      },
    );
  };
  return { ...block, changeLanguage };
}

export function codeHistory(
  editor: LexicalEditor,
  key: string,
  history: HistoryState,
) {
  let group: { kind: string; caret: number; time: number } | undefined;

  // Consume both shortcuts at the edge of this block's history. Otherwise
  // they could change a paragraph or a different code block out of view.
  function move(view: EditorView, redo: boolean) {
    group = undefined;
    const step = (redo ? history.redoStack : history.undoStack).at(-1);
    if (step?.editor !== editor) return true;
    const applies = step.editorState.read(() => {
      const node = $getNodeByKey(key);
      return (
        !node ||
        ($isCodeBlockNode(node) && node.getCode() !== view.state.doc.toString())
      );
    });
    if (applies) {
      editor.dispatchCommand(redo ? REDO_COMMAND : UNDO_COMMAND, undefined);
    }
    return true;
  }

  return [
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (
          event.isComposing ||
          event.altKey ||
          !(event.ctrlKey || event.metaKey)
        )
          return false;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return false;
        return move(view, key === 'y' || event.shiftKey);
      },
      beforeinput(event, view) {
        if (
          event.inputType !== 'historyUndo' &&
          event.inputType !== 'historyRedo'
        )
          return false;
        return move(view, event.inputType === 'historyRedo');
      },
    }),
    EditorView.updateListener.of(
      ({
        state,
        startState,
        docChanged,
        transactions,
        focusChanged,
        selectionSet,
      }) => {
        if (!docChanged) {
          if (focusChanged || selectionSet) group = undefined;
          return;
        }
        if (transactions.some((tr) => tr.annotation(Transaction.remote))) {
          group = undefined;
          return;
        }
        const change = transactions.find((tr) => tr.docChanged);
        const kind = change?.annotation(Transaction.userEvent);
        const caret = state.selection.main.head;
        const time = Date.now();
        const typing =
          kind === 'input.type' ||
          kind === 'delete.backward' ||
          kind === 'delete.forward';
        const beginsWord =
          kind === 'input.type' &&
          /\s/.test(state.sliceDoc(Math.max(0, caret - 1), caret));
        // CodeMirror marks the first change as input.type.compose.start.
        // Subsequent updates replace the same composition, even after a pause.
        const merge =
          kind === 'input.type.compose' ||
          (typing &&
            !beginsWord &&
            group?.kind === kind &&
            group.caret === startState.selection.main.head &&
            time - group.time < 750);
        group = typing ? { kind, caret, time } : undefined;

        // A nested editor can share its history with another field. Capture
        // this field before the first change so Undo restores the right one.
        if (history.current?.editor !== editor)
          history.current = { editor, editorState: editor.getEditorState() };
        editor.update(
          () => {
            const node = $getNodeByKey(key);
            if (!$isCodeBlockNode(node)) return;
            carets.set(node, startState.selection.main.head);
            node.setCode(state.doc.toString());
            carets.set(node.getLatest(), caret);
          },
          {
            tag: [
              merge ? HISTORY_MERGE_TAG : HISTORY_PUSH_TAG,
              SKIP_DOM_SELECTION_TAG,
            ],
            onUpdate: () => passToSlide(editor),
          },
        );
      },
    ),
  ];
}
