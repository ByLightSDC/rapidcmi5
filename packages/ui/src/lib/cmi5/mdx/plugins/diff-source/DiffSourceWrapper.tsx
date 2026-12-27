import React from 'react';
import { Alert } from '@mui/material';
import { useCellValues } from '@mdxeditor/gurx';
import { markdownProcessingError$, viewMode$ } from '@mdxeditor/editor';
import { editError$, slideTitle$ } from '../write-check/vars';
import { DiffViewer } from './DiffViewer';
import { SourceEditor } from './SourceEditor';

export const DiffSourceWrapper: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [error, viewMode, slideTitle, editError] = useCellValues(
    markdownProcessingError$,
    viewMode$,
    slideTitle$,
    editError$,
  );
  // keep the RTE always mounted, otherwise the state is lost
  return (
    <div className="mdxeditor-diff-source-wrapper">
      {error ? (
        <Alert severity="warning" role="status">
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
      {editError !== null ? (
        <Alert severity="warning" role="status">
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
      {viewMode === 'diff' ? <DiffViewer /> : null}
      {viewMode === 'source' ? <SourceEditor /> : null}
    </div>
  );
};
