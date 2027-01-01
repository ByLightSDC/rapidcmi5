import { createEmptyHistoryState } from '@lexical/react/LexicalHistoryPlugin.js';
import {
  addImportVisitor$,
  addToMarkdownExtension$,
  createRootEditorSubscription$,
  historyState$ as slideHistory$,
  exportLexicalTreeToMdast,
  exportVisitors$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  markdown$,
  MarkdownParseError,
  markdownProcessingError$,
  markdownSourceEditorValue$,
  MdastImportVisitor,
  mdastExtensions$,
  muteChange$,
  realmPlugin,
  setMarkdown$,
  toMarkdownExtensions$,
  toMarkdownOptions$,
  UnrecognizedMarkdownConstructError,
  viewMode$,
} from '@mdxeditor/editor';
import {
  $getRoot,
  CLEAR_HISTORY_COMMAND,
  HISTORIC_TAG,
  RootNode,
} from 'lexical';
import type { Realm } from '@mdxeditor/gurx';
import * as Mdast from 'mdast';
import { toMarkdown } from 'mdast-util-to-markdown';
import { withLineFeeds } from '../../util/lineFeeds';
import { showHeader } from '../diff-source/savedHeader';
import { sourceView$ } from '../diff-source/vars';
import { historyState$ } from '../history/vars';
import { keepContainers } from './keptContainers';
import {
  createTextReplacement,
  ReplaceResult,
  SettleResult,
  TextCheck,
} from './textReplacement';
import { getUnreadableReason } from './unreadableElements';
import { editError$, openedSlides$, slideTitle$ } from './vars';

export type { ReplaceResult, SettleResult, TextCheck } from './textReplacement';

/** Paste checks and slide writes must use the same Markdown extensions. */
export function slideMarkdownOptions(realm: Realm) {
  return {
    mdastExtensions: realm.getValue(mdastExtensions$),
    write: {
      extensions: realm.getValue(toMarkdownExtensions$),
      ...realm.getValue(toMarkdownOptions$),
    },
  };
}

/** The part of the open slide that the editor cannot write as Markdown. */
export type UnwritablePart = 'slide' | 'edit' | null;

export interface WriteCheck {
  getUnwritablePart: () => UnwritablePart;
  /**
   * Loads the text of another slide. Nothing of the slide before stays, also
   * when both have the same text or the new text cannot be loaded.
   */
  openSlide: (text: string) => void;
  /**
   * Passes the text of every field in a block to the slide, also while the
   * author types in it. In source mode it changes nothing.
   */
  settleFields: () => Promise<SettleResult>;
  /**
   * Replaces the text of the open slide as one edit, which one Undo takes back.
   * The slide changes before this returns, and the promise gives its text once
   * the new blocks have loaded. The given function reads the slide as a save
   * would write it. The other gives its stored text, unless it was edited.
   * A stored text is one that the file of the slide held, and it stays as it is
   * written.
   */
  replaceText: (
    text: string,
    readSlide: () => string,
    readUnedited: (shown: string) => string | undefined,
    isStored?: boolean,
  ) => Promise<ReplaceResult>;
  /**
   * Tells what replaceText would answer, and changes nothing. The given
   * function tells what a save would write for a text of the editor.
   */
  checkText: (
    text: string,
    readSlide: () => string,
    toSaved?: (text: string) => string,
  ) => TextCheck;
  /**
   * Returns how the view that is open writes a text. Nothing for a text that the
   * editor cannot show.
   */
  spellText: (text: string) => string | undefined;
  /**
   * Returns the slide as its file held it, while the editor shows a state that
   * Undo or a new text brought back.
   */
  getStoredText: () => string | undefined;
  /** Whether the author sees the source view and not the slide. */
  isSourceOpen: () => boolean;
  /**
   * Changes the header in the open source view to the one of the given text,
   * which has the same body. The author can go on typing meanwhile.
   */
  showHeader: (text: string) => void;
  /** Makes the editor hold a text that it failed to load. */
  keepText: (text: string, error: unknown) => void;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Refuses content that the editor would stop on or damage, and reports every
 * error of the other import visitors as an import error. The editor only keeps
 * the text of the slide for that kind of error.
 */
const MdastImportCheckVisitor: MdastImportVisitor<Mdast.Root> = {
  testNode: 'root',
  // This runs before the visitor of the editor.
  priority: 1,
  visitNode({ mdastNode, actions, descriptors }) {
    const reason = getUnreadableReason(
      mdastNode,
      descriptors.directiveDescriptors,
    );
    if (reason) throw new UnrecognizedMarkdownConstructError(reason);
    try {
      actions.nextVisitor();
    } catch (error) {
      if (
        error instanceof MarkdownParseError ||
        error instanceof UnrecognizedMarkdownConstructError
      ) {
        throw error;
      }
      throw new UnrecognizedMarkdownConstructError(reasonOf(error));
    }
  },
};

/**
 * Checks that the editor can write a slide back before the author edits it.
 *
 * The editor returns the text of its last successful export. After a failed
 * one that is the text of the slide before, or the text before the last edit.
 * A slide that cannot be written is therefore handled like one that cannot be
 * read: the editor keeps the text it was given and offers source mode.
 */
export const writeCheckPlugin = realmPlugin<{
  slideTitle: string;
  /** Receives the check once the editor is set up. */
  checkRef: { current: WriteCheck | null };
  /** Whether a dialog of the slide is open, which can hold a draft. */
  hasOpenDialog: () => boolean;
  /** Called for each edit that the editor cannot write. */
  onEditRefused: () => void;
  /** Called before a text is replaced. */
  onReplace: () => void;
  /** Called when a replacement or its Undo has loaded a text. */
  onReplaced: () => void;
  /** Called with a sentence for the author when Undo has to stop. */
  onUndoFailed: (reason: string) => void;
}>({
  init(realm, params) {
    if (!params) return;
    const { checkRef, onEditRefused } = params;
    // The editor gets each text here before it starts to load it.
    let loadText = '';

    const keepText = (text: string, error: string) => {
      realm.pubIn({
        [markdown$]: text,
        [markdownProcessingError$]: { error, source: text },
      });
    };

    /** Loads a text that the editor would skip because it last wrote the same. */
    const forceLoad = (text: string) => {
      realm.pubIn({ [muteChange$]: true, [markdown$]: `${text}\n.` });
      realm.pub(setMarkdown$, text);
      // The load ends later, and until then the editor gives this text.
      realm.pub(markdown$, text);
    };

    const $writeSlide = () => {
      const mdast = exportLexicalTreeToMdast({
        root: $getRoot(),
        visitors: realm.getValue(exportVisitors$),
        jsxComponentDescriptors: realm.getValue(jsxComponentDescriptors$),
        jsxIsAvailable: realm.getValue(jsxIsAvailable$),
      });
      return toMarkdown(mdast, slideMarkdownOptions(realm).write);
    };

    const $getWriteError = () => {
      try {
        $writeSlide();
        return null;
      } catch (error) {
        return reasonOf(error);
      }
    };

    realm.pub(slideTitle$, params.slideTitle);
    realm.pub(addImportVisitor$, MdastImportCheckVisitor);
    const containers = keepContainers(realm, () => slideMarkdownOptions(realm));
    realm.pub(addToMarkdownExtension$, containers.extension);

    realm.sub(setMarkdown$, (text) => {
      loadText = text;
      containers.read(text);
      // The editor skips a load of the text it last wrote. After a refused edit
      // it shows something else, so it has to load that text after all.
      if (
        realm.getValue(editError$) !== null &&
        realm.getValue(markdown$).trim() === text.trim()
      ) {
        forceLoad(text);
      }
    });
    // The editor mutes its changes from the start of a load to its end.
    realm.sub(muteChange$, (isLoading) => {
      if (isLoading) realm.pub(editError$, null);
    });

    realm.pub(createRootEditorSubscription$, (editor) => {
      const getUnwritablePart = (): UnwritablePart => {
        if (realm.getValue(markdownProcessingError$) !== null) return 'slide';
        // Changed text of source mode replaces the edit in rich text.
        if (
          realm.getValue(viewMode$) !== 'rich-text' &&
          withLineFeeds(realm.getValue(markdownSourceEditorValue$)) !==
            withLineFeeds(realm.getValue(markdown$))
        ) {
          return null;
        }
        // Undo and redo skip the transform below, so the content is read now.
        return editor.getEditorState().read($getWriteError) === null
          ? null
          : 'edit';
      };
      const replacement = createTextReplacement(realm, editor, {
        loadText: (text) => {
          editor.update(() => forceLoad(text), {
            discrete: true,
            tag: HISTORIC_TAG,
          });
        },
        $writeSlide,
        hasOpenDialog: params.hasOpenDialog,
        isEditUnwritable: () => getUnwritablePart() === 'edit',
        onReplace: params.onReplace,
        onReplaced: params.onReplaced,
        onUndoFailed: params.onUndoFailed,
      });
      checkRef.current = {
        getUnwritablePart,
        openSlide: (text) => {
          editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
          // The editors inside blocks share a history of their own.
          realm.pub(historyState$, createEmptyHistoryState());
          realm.pubIn({
            [editError$]: null,
            [markdownProcessingError$]: null,
            [openedSlides$]: realm.getValue(openedSlides$) + 1,
          });
          // A field on the previous slide can report its last state when
          // it unmounts. Only the loaded slide belongs in the new history.
          editor.update(() => forceLoad(text), {
            tag: HISTORIC_TAG,
            onUpdate: () => {
              realm.getValue(slideHistory$).current = {
                editor,
                editorState: editor.getEditorState(),
              };
            },
          });
        },
        settleFields: replacement.settleFields,
        replaceText: replacement.replaceText,
        checkText: replacement.checkText,
        spellText: replacement.spellText,
        getStoredText: replacement.getStoredText,
        isSourceOpen: () => realm.getValue(sourceView$) !== null,
        showHeader: (text) => {
          const view = realm.getValue(sourceView$);
          if (view) showHeader(view, text);
        },
        keepText: (text, error) => {
          keepText(text, reasonOf(error));
          // The failed load did not get to its end.
          realm.pub(muteChange$, false);
        },
      };

      // The transform of the root runs with every change, before the export.
      const removeTransform = editor.registerNodeTransform(RootNode, () => {
        if (realm.getValue(markdownProcessingError$) !== null) return;
        const error = $getWriteError();
        if (realm.getValue(muteChange$)) {
          if (error !== null) keepText(loadText, error);
          return;
        }
        realm.pub(editError$, error);
        if (error !== null) onEditRefused();
      });
      // A failed export stops the editor before this, so changed content that
      // gets here was written. Undo brings such content back as well.
      const removeListener = editor.registerUpdateListener(
        ({ dirtyElements, dirtyLeaves }) => {
          if (dirtyElements.size > 0 || dirtyLeaves.size > 0) {
            realm.pub(editError$, null);
          }
        },
      );
      return () => {
        replacement.unregister();
        removeTransform();
        removeListener();
      };
    });
  },
  update(realm, params) {
    realm.pub(slideTitle$, params?.slideTitle ?? '');
  },
});
