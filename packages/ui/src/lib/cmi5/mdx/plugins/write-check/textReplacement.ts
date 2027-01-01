import {
  createEmptyHistoryState,
  type HistoryState,
} from '@lexical/react/LexicalHistoryPlugin.js';
import { isolateHistory } from '@codemirror/commands';
import {
  $isFrontmatterNode,
  activeEditor$,
  codeBlockEditorDescriptors$,
  DirectiveDescriptor,
  directiveDescriptors$,
  importVisitors$,
  jsxComponentDescriptors$,
  markdown$,
  markdownProcessingError$,
  markdownSourceEditorValue$,
  syntaxExtensions$,
  usedLexicalNodes$,
  viewMode$,
  historyState$ as slideHistory$,
  importMarkdownToLexical,
  mdastExtensions$,
} from '@mdxeditor/editor';
import { Realm } from '@mdxeditor/gurx';
import { mergeRegister } from '@lexical/utils';
import {
  $getRoot,
  $isDecoratorNode,
  $isElementNode,
  $setSelection,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  CLEAR_HISTORY_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  createEditor,
  EditorState,
  getNearestEditorFromDOMNode,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  LexicalEditor,
  LexicalNode,
  REDO_COMMAND,
  RootNode,
  SELECTION_CHANGE_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import * as Mdast from 'mdast';
import {
  captureFields,
  getFieldDrafts,
  takeFieldDrafts,
} from '../../../../forms/autoSave';
import { importMdastTreeToLexical } from '../../util/importMarkdownToLexical';
import { withLineFeeds } from '../../util/lineFeeds';
import { validateYamlFrontmatter } from '../../util/validateYamlFrontmatter';
import {
  openedText,
  restartHistory,
  setStoredText,
  storedText,
} from '../diff-source/storedText';
import { sourceView$ } from '../diff-source/vars';
import {
  createHistory$,
  historyState$ as fieldHistory$,
} from '../history/vars';
import { holdsMdast } from '../shared/useNestedFieldCapture';
import { leaveFields } from '../shared/useUnwrapBlock';
import { load } from 'js-yaml';
import { getSelfReferenceError } from './selfReference';

export type SettleResult =
  | { status: 'settled' }
  | { status: 'refused'; reason: string };

export type ReplaceResult =
  /** The text is the one that the editor holds now, in its own spelling. */
  | { status: 'replaced'; text: string }
  | { status: 'unchanged' }
  /** The reason is a sentence for the author. */
  | { status: 'refused'; reason: string };

/** Whether the editor would take a text in place of the one of the slide. */
export type TextCheck =
  /** The text is the one that the slide would get, as the editor writes it. */
  | { status: 'ready'; text: string }
  | Exclude<ReplaceResult, { status: 'replaced' }>;

/** How long the blocks of a new text have to load before its Undo is ready. */
const loadTime = 100;

/** Everything that an author does begins with one of these events. */
const authorEvents = ['pointerdown', 'click', 'keydown', 'beforeinput', 'drop'];

/** The tags of the changes that blocks make to the slide while they load. */
const loadTags = [HISTORY_MERGE_TAG, HISTORY_PUSH_TAG];

const unfinishedFieldReason =
  'A change in a block of this slide is not finished. Look for a field with an error or wait until it is saved, and try again.';
const openDialogReason =
  'A dialog of the slide is open. Save or cancel it, and try again.';
const unwritableEditReason =
  'The last changes to this slide cannot be saved. Undo them, and try again.';
const comparisonReason =
  'The slide is open in the comparison view. Close it, and try again.';
const sourceLoadingReason =
  'The source view is still opening. Try again in a moment.';

type HistoryStep = HistoryState['undoStack'][number];

/** A slide as it was on one side of a replacement. */
interface Slide {
  text: string;
  /** Missing when the editor could not show the slide. */
  state?: EditorState;
  /** The slide as its file holds it, if that is not what the editor writes. */
  stored?: string;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Compares two texts by what the editor keeps of them. */
const isSameText = (first: string, second: string) =>
  first.trim() === second.trim();

const inParagraph = (
  children: Mdast.PhrasingContent[],
): Mdast.RootContent[] => [{ type: 'paragraph', children }];

/**
 * Returns the content that the fields of a block read for themselves, each as
 * the blocks that its field holds.
 */
const getFieldContents = (
  node: Mdast.Nodes,
  descriptors: DirectiveDescriptor[],
): Mdast.RootContent[][] => {
  switch (node.type) {
    case 'table':
      return node.children.flatMap((row) =>
        row.children.map((cell) => inParagraph(cell.children)),
      );
    case 'footnoteDefinition':
      return [node.children];
    case 'containerDirective':
    case 'leafDirective':
    case 'textDirective': {
      // The form of an activity reads its content without a field.
      const descriptor = descriptors.find(({ testNode }) => testNode(node));
      if (!descriptor?.hasChildren) return [];
      return [
        node.type === 'containerDirective'
          ? node.children
          : inParagraph(node.children),
      ];
    }
    default:
      return [];
  }
};

const $getNodesBelow = (node: LexicalNode): LexicalNode[] =>
  $isElementNode(node)
    ? node.getChildren().flatMap((child) => [child, ...$getNodesBelow(child)])
    : [];

/**
 * Replaces the whole text of a slide as one edit.
 *
 * A replacement is a border in the history. The steps before it go away, and
 * one step stands for the whole slide from before. What the author does later
 * comes after that step in the ordinary history of the editor. Undo at the
 * border shows the slide from before as if it was opened again, and Redo then
 * brings the replacement back.
 * @param realm The realm of the slide
 * @param editor The root editor of the slide
 * @param options.loadText Loads a text into the rich text editor
 * @param options.$writeSlide Writes the slide of the active editor as Markdown
 * @param options.hasOpenDialog Whether a dialog of the slide holds a draft
 * @param options.isEditUnwritable Whether a change of the author cannot be saved
 * @param options.onReplace Called before a text is put in
 * @param options.onReplaced Called at once after a text was put in
 * @param options.onUndoFailed Called with the reason when Undo has to stop
 */
export function createTextReplacement(
  realm: Realm,
  editor: LexicalEditor,
  options: {
    loadText: (text: string) => void;
    $writeSlide: () => string;
    hasOpenDialog: () => boolean;
    isEditUnwritable: () => boolean;
    onReplace: () => void;
    onReplaced: () => void;
    onUndoFailed: (reason: string) => void;
  },
) {
  const { loadText, $writeSlide, hasOpenDialog, isEditUnwritable } = options;
  const { onReplace, onReplaced, onUndoFailed } = options;
  // The slide on the other side of the last replacement, and the steps that
  // lead to it.
  let border: { slide: Slide; way: 'undoStack' | 'redoStack' } | undefined;
  // Puts back the steps after the border, once Redo has crossed it.
  let restoreSteps: (() => void) | undefined;
  const borderSteps = new WeakSet<HistoryStep>();
  let isCrossing = false;
  let endLoading: () => void = () => undefined;
  // How the file held the states of the slide that Undo can return to. A state
  // that the author writes again has another root.
  let storedStates = new WeakMap<RootNode, { shown: string; stored: string }>();
  // How often something else than a block that loads changed the text.
  let editCount = 0;
  let lastText = '';
  // The last stored text that a replacement gave back in the source view.
  let restoredText: string | undefined;

  const isRichText = () => realm.getValue(viewMode$) === 'rich-text';
  const getText = () =>
    realm.getValue(isRichText() ? markdown$ : markdownSourceEditorValue$);

  const getRoot = () => editor.getEditorState().read($getRoot);
  const keepStored = (stored: string) =>
    storedStates.set(getRoot(), {
      shown: withLineFeeds(realm.getValue(markdown$)),
      stored,
    });

  /**
   * Returns a function that keeps the stored text now and once the blocks have
   * loaded. They can write their part anew, which is no edit of the slide. The
   * blocks of a kept state do not, so any other text there is an edit.
   */
  const keepWhileLoading = (
    stored: string | undefined,
    isKeptState = false,
  ) => {
    let before: number | string | undefined;
    const getVersion = () =>
      isKeptState ? realm.getValue(markdown$) : editCount;
    return () => {
      before ??= getVersion();
      if (stored !== undefined && before === getVersion()) keepStored(stored);
    };
  };

  /** Returns how the file held the slide, if Undo or a new text restored it. */
  const getStoredText = () => {
    const stored = realm.getValue(sourceView$)?.state.field(storedText);
    if (!isRichText() && stored !== openedText) return stored;
    const state = storedStates.get(getRoot());
    return state?.shown === withLineFeeds(getText()) ? state.stored : undefined;
  };

  const showButtons = () => {
    const { undoStack, redoStack } = realm.getValue(slideHistory$);
    const active = realm.getValue(activeEditor$);
    active?.dispatchCommand(CAN_UNDO_COMMAND, undoStack.length > 0);
    active?.dispatchCommand(CAN_REDO_COMMAND, redoStack.length > 0);
  };

  const getFields = () =>
    Array.from(
      editor.getRootElement()?.querySelectorAll('[data-lexical-editor]') ?? [],
      getNearestEditorFromDOMNode,
    );

  /**
   * Keeps the steps of Redo and returns a function that puts them back. A slide
   * that is shown again has new fields, which each take the place of an old one.
   */
  const keepSteps = () => {
    const fields = getFields();
    const active = getNearestEditorFromDOMNode(document.activeElement);
    const histories = [slideHistory$, fieldHistory$].map((cell) => {
      const history = realm.getValue(cell);
      return { history, kept: { ...history } };
    });
    return () => {
      const shown = getFields();
      // A block that still loads would move the fields to other places.
      if (shown.length !== fields.length) shown.length = 0;
      const inField = (step: HistoryStep | null) => {
        const field = step && shown[fields.indexOf(step.editor)];
        // A list of blocks does not pass on what they hold, but the slide does.
        const isList = step?.editorState.read(() =>
          $getRoot().getChildren().every($isDecoratorNode),
        );
        return field && !isList ? { ...step, editor: field } : undefined;
      };
      for (const { history, kept } of histories) {
        history.redoStack = kept.redoStack.flatMap((step) =>
          step.editor === editor ? step : (inField(step) ?? []),
        );
        history.current = inField(kept.current) ?? history.current;
      }
      const field = shown[fields.indexOf(active)];
      field?.getRootElement()?.focus({ preventScroll: true });
    };
  };

  /** Takes all steps out of a history and leaves only the border in it. */
  const leaveBorder = (history: HistoryState) => {
    // The editors keep this object, so its content changes instead.
    Object.assign(history, { undoStack: [], redoStack: [] });
    if (border) {
      const step = createEditor();
      const borderStep = {
        editor: Object.assign(step, {
          setEditorState: () => reachBorder(history),
        }),
        editorState: step.getEditorState(),
      };
      borderSteps.add(borderStep);
      history[border.way].push(borderStep);
    }
    return history;
  };

  const startHistory = () => {
    const slideHistory = leaveBorder(realm.getValue(slideHistory$));
    slideHistory.current = { editor, editorState: editor.getEditorState() };
    // Some fields share a history of their own, which leads to the slide too.
    leaveBorder(realm.getValue(fieldHistory$));
    if (border?.way === 'undoStack') restoreSteps?.();
    showButtons();
  };

  /** Shows a slide in rich text without a step in the history. */
  const showSlide = (show: () => void) => {
    leaveFields(editor);
    // A field that lost the focus writes to the slide with the next update.
    editor.read(() => undefined);
    // Leaving a field inside another block marks the outer one as changed. No
    // field waited before, so the slide has its text, and its block goes away.
    const left = getFieldDrafts(editor).map(({ key }) => key);
    realm.pub(markdownProcessingError$, null);
    show();
    takeFieldDrafts(editor, left);
    // The last step can belong to a field that is gone.
    realm.getValue(fieldHistory$).current = null;
    // The editor in use can be gone, and Undo has to reach the slide.
    realm.pub(activeEditor$, editor);
    editor.getRootElement()?.focus({ preventScroll: true });
  };

  /** Returns how the editor writes a text, or why it cannot show it. */
  const tryText = (text: string) => {
    const { isValid, error, details } = validateYamlFrontmatter(text);
    if (!isValid) return { error: `${error}: ${details}` };
    const importOptions = {
      visitors: realm.getValue(importVisitors$),
      jsxComponentDescriptors: realm.getValue(jsxComponentDescriptors$),
      directiveDescriptors: realm.getValue(directiveDescriptors$),
      codeBlockEditorDescriptors: realm.getValue(codeBlockEditorDescriptors$),
    };
    let written = '';
    let reason: string | null = null;
    const read = ($import: () => void) => {
      const contents: Mdast.RootContent[][] = [];
      createEditor({ nodes: realm.getValue(usedLexicalNodes$) }).update(
        () => {
          try {
            $import();
            for (const node of $getNodesBelow($getRoot())) {
              if ($isFrontmatterNode(node)) {
                reason ??= getSelfReferenceError(load(node.getYaml())) ?? null;
              }
              if (!holdsMdast(node)) continue;
              contents.push(
                ...getFieldContents(
                  node.getMdastNode(),
                  importOptions.directiveDescriptors,
                ),
              );
            }
          } catch (error) {
            reason ??= reasonOf(error);
          }
        },
        { discrete: true },
      );
      // A field shows its content in an editor of its own, which reads it later.
      for (const children of contents) {
        read(() =>
          importMdastTreeToLexical({
            ...importOptions,
            root: $getRoot(),
            mdastRoot: { type: 'root', children },
          }),
        );
      }
    };
    read(() => {
      importMarkdownToLexical({
        ...importOptions,
        root: $getRoot(),
        markdown: text,
        syntaxExtensions: realm.getValue(syntaxExtensions$),
        mdastExtensions: realm.getValue(mdastExtensions$),
      });
      written = $writeSlide().trim();
    });
    return reason === null ? { written } : { error: reason };
  };

  const getRefusal = () => {
    if (realm.getValue(viewMode$) === 'diff') return comparisonReason;
    if (hasOpenDialog()) return openDialogReason;
    if (getFieldDrafts(editor).length > 0) return unfinishedFieldReason;
    if (isEditUnwritable()) return unwritableEditReason;
    return isRichText() || realm.getValue(sourceView$)
      ? undefined
      : sourceLoadingReason;
  };

  /**
   * Waits for the blocks of a text, which change the slide as they load. What the
   * author does next ends the wait first, so it is already a step of its own.
   */
  const waitForBlocks = (onLoaded: () => void) => {
    let loaded: string | undefined;
    const setLoaded = () => {
      onLoaded();
      loaded = realm.getValue(markdown$);
    };
    const timer = setTimeout(setLoaded, loadTime);
    const end = () => endLoading();
    endLoading = () => {
      endLoading = () => undefined;
      clearTimeout(timer);
      authorEvents.forEach((name) =>
        window.removeEventListener(name, end, true),
      );
      // A block can load later as well. A finished upload changes the text.
      if (loaded === undefined || loaded === realm.getValue(markdown$)) {
        setLoaded();
      }
    };
    authorEvents.forEach((name) => window.addEventListener(name, end, true));
  };

  /** Shows another slide in rich text and keeps this one behind the border. */
  const crossBorder = (
    way: 'undoStack' | 'redoStack',
    stored: string | undefined,
    show: () => void,
    onLoaded: () => void,
  ) => {
    const isShown = realm.getValue(markdownProcessingError$) === null;
    const text = getText();
    showSlide(() => {
      const state = isShown ? editor.getEditorState() : undefined;
      border = { slide: { text, stored, state }, way };
      show();
    });
    startHistory();
    // The blocks add steps to the history.
    waitForBlocks(() => {
      startHistory();
      onLoaded();
    });
  };

  const spellText = (text: string) =>
    isRichText() ? tryText(text).written : text;

  const checkText = (
    text: string,
    readSlide: () => string,
    toSaved = (written: string) => written,
  ): TextCheck => {
    const refusal = getRefusal();
    if (refusal) return { status: 'refused', reason: refusal };
    if (isSameText(text, getText()) || isSameText(text, readSlide())) {
      return { status: 'unchanged' };
    }
    const { written, error } = tryText(text);
    if (written === undefined) {
      const reason = `The editor cannot show the new text. ${error}`;
      return { status: 'refused', reason };
    }
    // The source view keeps a text as it was typed.
    const saved = toSaved(isRichText() ? written : text);
    // The editor can write another spelling of the slide as it was.
    return isSameText(withLineFeeds(saved), withLineFeeds(readSlide()))
      ? { status: 'unchanged' }
      : { status: 'ready', text: saved };
  };

  const replaceText = async (
    text: string,
    readSlide: () => string,
    readUnedited: (shown: string) => string | undefined,
    isStored = false,
  ): Promise<ReplaceResult> => {
    endLoading();
    const check = checkText(text, readSlide);
    // A stored text can differ from the slide in its spelling alone.
    if (check.status === 'refused') return check;
    if (check.status === 'unchanged' && !isStored) return check;
    const before = getText();
    const stored = readSlide();
    onReplace();
    restoreSteps = undefined;

    const view = realm.getValue(sourceView$);
    if (!isRichText() && view) {
      // Undo in rich text can also return to the slide behind this view.
      const behind = realm.getValue(markdown$);
      const isSame = withLineFeeds(behind) === withLineFeeds(before);
      const storedBehind = isSame ? stored : readUnedited(behind);
      if (storedBehind !== undefined) keepStored(storedBehind);
      border = undefined;
      startHistory();
      restartHistory(view);
      // Undo returns to the state before a change, which has to hold this.
      view.dispatch({ effects: setStoredText.of(stored) });
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        effects: isStored ? setStoredText.of(text) : [],
        annotations: isolateHistory.of('full'),
      });
      if (isStored) restoredText = text;
      onReplaced();
      return { status: 'replaced', text: readSlide() };
    }

    const keep = keepWhileLoading(isStored ? text : undefined);
    // The answer is read before anything else can replace this text.
    const answer = new Promise<string>((resolve) =>
      crossBorder(
        'undoStack',
        stored,
        () => loadText(text),
        () => {
          keep();
          resolve(readSlide());
        },
      ),
    );
    keep();
    onReplaced();
    return { status: 'replaced', text: await answer };
  };

  const settleFields = async (): Promise<SettleResult> => {
    if (hasOpenDialog()) {
      return { status: 'refused', reason: openDialogReason };
    }
    // A field behind the source view would replace what the author types there.
    if (isRichText()) {
      try {
        await captureFields(editor);
      } catch (error) {
        console.error('A field of the slide could not be saved.', error);
        return { status: 'refused', reason: unfinishedFieldReason };
      }
    }
    return isEditUnwritable()
      ? { status: 'refused', reason: unwritableEditReason }
      : { status: 'settled' };
  };

  /** Takes back the step at the border, or a later one of the slide. */
  const goBack = async (start: NonNullable<typeof border>) => {
    const { slide, way } = start;
    // The fields with a history of their own get here before the slide does.
    const next = realm.getValue(slideHistory$)[way].at(-1);
    if (!next || !borderSteps.has(next)) {
      const isUndo = way === 'undoStack';
      editor.dispatchCommand(isUndo ? UNDO_COMMAND : REDO_COMMAND, undefined);
      return;
    }
    // A field that passes on its text can end Redo, so its steps are kept now.
    if (way === 'undoStack') restoreSteps = keepSteps();
    // The text of a field that still waits stays with the slide it is in.
    if (getFieldDrafts(editor).length > 0) {
      const result = await settleFields();
      if (result.status === 'refused') {
        onUndoFailed(result.reason);
        return;
      }
    }
    if (border !== start) return;
    const { text, state, stored } = slide;
    const keep = keepWhileLoading(stored, state !== undefined);
    crossBorder(
      way === 'undoStack' ? 'redoStack' : 'undoStack',
      getStoredText(),
      () => {
        if (state) editor.setEditorState(state, { tag: HISTORIC_TAG });
        else loadText(text);
      },
      keep,
    );
    keep();
    // The editor reports a changed state itself, but not a loaded text.
    if (!state) onReplaced();
  };

  /** Handles an Undo or Redo that has come to the border in a history. */
  const reachBorder = (history: HistoryState) => {
    const start = border;
    const borderStep = history.current;
    if (!start || !borderStep) return;
    // The command moved the last step over to get here. It goes back, because
    // the step only counts once the fields have passed on their text.
    const { way } = start;
    const back = way === 'undoStack' ? 'redoStack' : 'undoStack';
    history.current = history[back].pop() ?? null;
    history[way].push(borderStep);
    if (isCrossing) return;
    isCrossing = true;
    // The command ends first, because the fields can go away in this step.
    setTimeout(() => {
      goBack(start)
        .catch((error: unknown) => {
          console.error('The slide could not be brought back.', error);
          onUndoFailed(
            `The slide could not be brought back. ${reasonOf(error)}`,
          );
        })
        .finally(() => {
          isCrossing = false;
          showButtons();
        });
    });
  };
  // The cells of a table each have a history of their own.
  realm.pub(createHistory$, () => leaveBorder(createEmptyHistoryState()));

  const forget = () => {
    endLoading();
    border = undefined;
    restoredText = undefined;
    storedStates = new WeakMap();
  };

  const unregister = mergeRegister(
    editor.registerUpdateListener(({ tags }) => {
      const text = realm.getValue(markdown$);
      const isLoad = loadTags.some((tag) => tags.has(tag));
      if (text !== lastText && !isLoad) editCount += 1;
      lastText = text;
    }),
    // The source view goes away with what it knows of the file. An edit there
    // has already dropped the stored text.
    realm.sub(viewMode$, (viewMode) => {
      const stored = realm.getValue(sourceView$)?.state.field(storedText);
      if (viewMode !== 'rich-text' || typeof stored !== 'string') return;
      if (stored !== restoredText) return;
      const keep = keepWhileLoading(stored);
      // This ends together with the load of the text in rich text.
      editor.update(() => undefined, { onUpdate: keep });
      waitForBlocks(keep);
    }),
    editor.registerCommand(
      CLEAR_HISTORY_COMMAND,
      () => {
        forget();
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    // Only one editor may have a cursor. After a new text, Lexical can leave the
    // one of the slide when the author clicks in a field. Each key would then
    // put the slide in the history in place of the last step of the field.
    editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      (_, source) => {
        if (source !== editor) $setSelection(null);
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
  );

  return {
    checkText,
    spellText,
    getStoredText,
    replaceText,
    settleFields,
    unregister: () => {
      forget();
      unregister();
    },
  };
}
