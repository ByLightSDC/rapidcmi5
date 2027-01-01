import React from 'react';
import { Alert } from '@mui/material';
import { useCellValues } from '@mdxeditor/gurx';
import {
  markdown$,
  markdownProcessingError$,
  markdownSourceEditorValue$,
  viewMode$,
} from '@mdxeditor/editor';
import { editError$, openedSlides$, slideTitle$ } from '../write-check/vars';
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
  ] = useCellValues(
    markdownProcessingError$,
    viewMode$,
    slideTitle$,
    editError$,
    markdown$,
    markdownSourceEditorValue$,
    openedSlides$,
  );
  // Changed text of source mode replaces the edit that cannot be saved.
  const isEditReplaced = viewMode !== 'rich-text' && sourceText !== markdown;
  // keep the RTE always mounted, otherwise the state is lost
  return (
    <div className="mdxeditor-diff-source-wrapper">
      {error ? (
        <Alert severity="warning">
          <p>
            The slide "{slideTitle}" cannot be edited in rich text. Its text is
            kept as it is.
          </p>
          <p>Use Edit Markdown to fix the text, then choose Back to editor.</p>
          <details>
            <summary>Details</summary>
            {error.error}
          </details>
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
          display: viewMode === 'rich-text' && error == null ? 'block' : 'none',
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
