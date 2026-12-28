import {
  createEmptyHistoryState,
  HistoryState,
} from '@lexical/react/LexicalHistoryPlugin.js';
import {
  addImportVisitor$,
  createRootEditorSubscription$,
  exportLexicalTreeToMdast,
  exportVisitors$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  markdown$,
  MarkdownParseError,
  markdownProcessingError$,
  markdownSourceEditorValue$,
  MdastImportVisitor,
  muteChange$,
  NodeRef,
  realmPlugin,
  setMarkdown$,
  ToMarkdownExtension,
  toMarkdownExtensions$,
  ToMarkdownOptions,
  toMarkdownOptions$,
  UnrecognizedMarkdownConstructError,
  viewMode$,
} from '@mdxeditor/editor';
import { $getRoot, CLEAR_HISTORY_COMMAND, RootNode } from 'lexical';
import * as Mdast from 'mdast';
import { toMarkdown } from 'mdast-util-to-markdown';
import { historyState$ } from '../history/vars';
import { editError$, openedSlides$, slideTitle$ } from './vars';

// The editor exports these cells, but its types leave them out.
declare module '@mdxeditor/editor' {
  export const historyState$: NodeRef<HistoryState>;
  export const toMarkdownExtensions$: NodeRef<ToMarkdownExtension[]>;
  export const toMarkdownOptions$: NodeRef<ToMarkdownOptions>;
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
  /** Makes the editor hold a text that it failed to load. */
  keepText: (text: string, error: unknown) => void;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Reports every error of the other import visitors as an import error. The
 * editor only keeps the text of the slide for that kind of error.
 */
const MdastImportCheckVisitor: MdastImportVisitor<Mdast.Root> = {
  testNode: 'root',
  // This runs before the visitor of the editor.
  priority: 1,
  visitNode({ actions }) {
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
  /** Called for each edit that the editor cannot write. */
  onEditRefused: () => void;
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

    const $getWriteError = () => {
      try {
        const mdast = exportLexicalTreeToMdast({
          root: $getRoot(),
          visitors: realm.getValue(exportVisitors$),
          jsxComponentDescriptors: realm.getValue(jsxComponentDescriptors$),
          jsxIsAvailable: realm.getValue(jsxIsAvailable$),
        });
        toMarkdown(mdast, {
          extensions: realm.getValue(toMarkdownExtensions$),
          ...realm.getValue(toMarkdownOptions$),
        });
        return null;
      } catch (error) {
        return reasonOf(error);
      }
    };

    realm.pub(slideTitle$, params.slideTitle);
    realm.pub(addImportVisitor$, MdastImportCheckVisitor);

    realm.sub(setMarkdown$, (text) => {
      loadText = text;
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
      checkRef.current = {
        getUnwritablePart: () => {
          if (realm.getValue(markdownProcessingError$) !== null) return 'slide';
          // Changed text of source mode replaces the edit in rich text.
          if (
            realm.getValue(viewMode$) !== 'rich-text' &&
            realm.getValue(markdownSourceEditorValue$) !==
              realm.getValue(markdown$)
          ) {
            return null;
          }
          // Undo and redo skip the transform below, so the content is read now.
          return editor.getEditorState().read($getWriteError) === null
            ? null
            : 'edit';
        },
        openSlide: (text) => {
          editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
          // The editors inside blocks share a history of their own.
          realm.pub(historyState$, createEmptyHistoryState());
          realm.pubIn({
            [editError$]: null,
            [markdownProcessingError$]: null,
            [openedSlides$]: realm.getValue(openedSlides$) + 1,
          });
          forceLoad(text);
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
        removeTransform();
        removeListener();
      };
    });
  },
  update(realm, params) {
    realm.pub(slideTitle$, params?.slideTitle ?? '');
  },
});
