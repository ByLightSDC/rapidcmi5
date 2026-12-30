import { Extension } from '@codemirror/state';
import { DiffSourceWrapper } from './DiffSourceWrapper';
import { commentPreview$, editorInPlayback$ } from '../../state/vars';
import { commentPlacementError } from '../write-check/unreadableElements';
import { Cell, map } from '@mdxeditor/gurx';
import {
  realmPlugin,
  type RealmPlugin,
  markdown$,
  markdownProcessingError$,
  ViewMode,
  addEditorWrapper$,
  viewMode$,
} from '@mdxeditor/editor';

/** @internal */
export const diffMarkdown$ = Cell('');

/** @internal */
export const cmExtensions$ = Cell<Extension[]>([]);

/** @internal */
export const readOnlyDiff$ = Cell(false);

const previewPlugins$ = Cell<RealmPlugin[] | null>(null);

/**
 * @group Diff/Source
 */
export const diffSourcePlugin = realmPlugin<{
  /**
   * The initial view mode of the editor.
   * @default 'rich-text'
   */
  viewMode?: ViewMode;
  /** Reads a slide with author comments separately from the editable document. */
  previewPlugins?: RealmPlugin[];
  /**
   * The markdown to show in the diff editor.
   * @default ''
   */
  diffMarkdown?: string;
  /**
   * Optional, additional CodeMirror extensions to load in the diff/source mode.
   */
  codeMirrorExtensions?: Extension[];
  /**
   * Set the diff editor to read-only.
   * @default false
   */
  readOnlyDiff?: boolean;
}>({
  update: (r, params) => {
    r.pubIn({
      [diffMarkdown$]: params?.diffMarkdown ?? '',
      [previewPlugins$]: params?.previewPlugins ?? null,
    });
  },

  init(r, params) {
    // Read comments out of the learner view without touching the source or
    // the Undo history, even when a comment prevents rich text editing.
    r.link(
      r.pipe(
        r.combine(
          previewPlugins$,
          editorInPlayback$,
          viewMode$,
          markdown$,
          markdownProcessingError$,
        ),
        map(([plugins, playback, mode, text, error]) =>
          playback &&
          mode === 'rich-text' &&
          text.includes('<!--') &&
          (!error || error.error.startsWith(commentPlacementError))
            ? plugins
            : null,
        ),
      ),
      commentPreview$,
    );
    r.pubIn({
      [previewPlugins$]: params?.previewPlugins ?? null,
      [diffMarkdown$]: params?.diffMarkdown ?? '',
      [cmExtensions$]: params?.codeMirrorExtensions ?? [],
      [addEditorWrapper$]: DiffSourceWrapper,
      [readOnlyDiff$]: params?.readOnlyDiff ?? false,
      [viewMode$]: params?.viewMode ?? 'rich-text',
    });
  },
});
