import React from 'react';
import { Alert } from '@mui/material';
import { useCellValues } from '@mdxeditor/gurx';
import {
  MDXEditor,
  markdown$,
  markdownProcessingError$,
  markdownSourceEditorValue$,
  viewMode$,
} from '@mdxeditor/editor';
import { editError$, openedSlides$, slideTitle$ } from '../write-check/vars';
import { commentPreview$ } from '../../state/vars';
import { DiffViewer } from './DiffViewer';
import { SourceEditor } from './SourceEditor';

export const DiffSourceWrapper: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const [
    error,
    viewMode,
    slideTitle,
    editError,
    markdown,
    sourceText,
    openedSlides,
    preview,
  ] = useCellValues(
    markdownProcessingError$,
    viewMode$,
    slideTitle$,
    editError$,
    markdown$,
    markdownSourceEditorValue$,
    openedSlides$,
    commentPreview$,
  );
  // Changed text of source mode replaces the edit that cannot be saved.
  const isEditReplaced = viewMode !== 'rich-text' && sourceText !== markdown;
  // keep the RTE always mounted, otherwise the state is lost
  return (
    <div className="mdxeditor-diff-source-wrapper">
      {preview && (
        <MDXEditor
          key={markdown}
          readOnly
          markdown={markdown}
          plugins={preview}
        />
      )}
      {error && !preview ? (
        <Alert severity="warning">
          <p>
            The slide "{slideTitle}" cannot be edited in rich text. Its text is
            kept as it is.
          </p>
          <p>{error.error}.</p>
          <p>
            You can edit it in source mode with Edit Markdown, and switch to
            rich text mode when you are ready.
          </p>
        </Alert>
      ) : null}
      {editError !== null && !isEditReplaced ? (
        <Alert severity="warning">
          <p>
            The last changes to the slide "{slideTitle}" cannot be saved. Undo
            them to go on.
          </p>
          <p>{editError}.</p>
        </Alert>
      ) : null}
      <div
        className="mdxeditor-rich-text-editor"
        style={{
          display:
            !preview && viewMode === 'rich-text' && error == null
              ? 'block'
              : 'none',
        }}
      >
        {children}
      </div>
      {/* Each slide gets a new editor, so no text or undo step stays. */}
      {viewMode === 'diff' ? <DiffViewer key={openedSlides} /> : null}
      {viewMode === 'source' ? <SourceEditor key={openedSlides} /> : null}
    </div>
  );
};
