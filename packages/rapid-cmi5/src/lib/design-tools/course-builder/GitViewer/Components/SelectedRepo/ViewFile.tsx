import { useDispatch, useSelector } from 'react-redux';
import * as monaco from 'monaco-editor';
import { Editor } from '@monaco-editor/react';
import { useCallback, useState, useEffect, useRef, useContext } from 'react';
import { Box, Typography } from '@mui/material';
import {
  RepoState,
  setFileContent,
  setSelectedFile,
} from '../../../../../state/store/repoManagerReducer';
import { RootState, AppDispatch } from '../../../../../state/store/store';
import { useAskBeforeUnload } from '../../../../../services/storage/useAskBeforeUnload';
import { courseReadError } from '../../../../../state/store/courseBuilderReducer';
import { useFileStep } from '../../../../../app/leaveStep';
import { registerUnsavedText } from '../../../../../services/storage/unsavedText';
import { ButtonModalCancelUi } from '@rapid-cmi5/ui';

/* Icons */
import { Stack, useTheme } from '@mui/system';
import path from 'path-browserify';
import { validateMarkdownDirectives } from '@rapid-cmi5/cmi5-build-common';
import { parseConflictBlocksFromModel } from './mergeConflictHelpers';
import { GitContext } from '../../../../../state/session/GitContext';

const titleSxProps = { fontFamily: 'monospace' };

export default function ViewFile() {
  const { fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  if (!fileState.selectedFile || !fileState.fileType) return null;
  return <OpenFile key={fileState.selectedFile} fileState={fileState} />;
}

function OpenFile({ fileState }: Pick<RepoState, 'fileState'>) {
  const { handleUpdateFile } = useContext(GitContext);

  const dispatch = useDispatch<AppDispatch>();
  const theme = useTheme();
  const [monacoEditorTheme, setMonacoEditorTheme] = useState(
    theme.palette.mode === 'light' ? 'light' : 'vs-dark',
  );

  const ask = useFileStep();
  const readError = useSelector(courseReadError);
  const { selectedFile, fileContent, fileType } = fileState;
  const [draft, setDraft] = useState<string>();
  const saved = typeof fileContent === 'string' ? fileContent : '';
  const editorContent = draft ?? saved;
  const isSavable = draft !== undefined;
  const [numberOfErrors, setNumberOfErrors] = useState(0);
  const [monacoRef, setMonacoRef] = useState<typeof monaco | null>(null);
  const [editorRef, setEditorRef] =
    useState<monaco.editor.IStandaloneCodeEditor | null>(null);
  const validateEditorContent = useCallback(
    (content: string) => {
      if (!fileState.selectedFile?.endsWith('.md') && !monacoRef && !editorRef)
        return;
      try {
        const errorMarkers = validateMarkdownDirectives(content);
        setNumberOfErrors(errorMarkers.length);
        const model = editorRef?.getModel();
        if (model) {
          monacoRef?.editor.setModelMarkers(
            model,
            'directive-validator',
            errorMarkers,
          );
        }
      } catch (e) {
        console.error('Validation parse error:', e);
      }
    },
    [editorRef, fileState.selectedFile, monacoRef],
  );

  const decorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);

  useEffect(() => {
    validateEditorContent(editorContent);
  }, [editorContent, validateEditorContent]);

  /**
   * UE sets mdx theme when MUI theme changes
   */
  useEffect(() => {
    setMonacoEditorTheme(theme.palette.mode === 'light' ? 'light' : 'vs-dark');
  }, [theme]);

  useEffect(() => {
    if (!editorRef) return;
    const blocks = parseConflictBlocksFromModel(editorContent);
    const decos: monaco.editor.IModelDeltaDecoration[] = [];

    for (const b of blocks) {
      if (b.right_start && b.right_end) {
        decos.push({
          range: new monaco.Range(b.right_start, 1, b.right_end + 1, 1),
          options: {
            isWholeLine: true,
            className: 'mergeRight',
            stickiness:
              monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        });
      }
      if (b.left_start && b.left_end) {
        decos.push({
          range: new monaco.Range(b.left_start - 1, 1, b.left_end, 1),
          options: {
            isWholeLine: true,
            className: 'mergeLeft',
            stickiness:
              monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        });
      }
    }

    decorationsRef.current?.set(decos);
  }, [editorRef, editorContent]);

  useAskBeforeUnload(isSavable);
  useEffect(() => {
    if (!selectedFile || !fileType || fileType === 'image') return;
    return registerUnsavedText({
      isUnsaved: () => isSavable,
      texts: () => [{ name: selectedFile, text: editorContent, isOpen: true }],
      file: {
        savedMessage: editorContent === saved ? readError : undefined,
        discard: () => setDraft(undefined),
        save: async () => {
          await handleUpdateFile(selectedFile, editorContent);
          setDraft((current) =>
            current === editorContent ? undefined : current,
          );
        },
      },
    });
  }, [
    editorContent,
    fileType,
    handleUpdateFile,
    isSavable,
    readError,
    saved,
    selectedFile,
  ]);

  const handleCancel = async () => {
    if (!(await ask('navigate'))) return;
    dispatch(setFileContent({ content: null, type: null }));
    dispatch(setSelectedFile(null));
  };

  const fileExtensionToLanguageMap: Record<string, string> = {
    js: 'javascript',
    ts: 'typescript',
    jsx: 'javascript',
    tsx: 'typescript',
    py: 'python',
    java: 'java',
    cpp: 'cpp',
    c: 'c',
    cs: 'csharp',
    html: 'html',
    css: 'css',
    json: 'json',
    yaml: 'yaml',
    md: 'markdown',
    php: 'php',
    sql: 'sql',
    sh: 'shell',
  };

  const getLanguageFromFilename = (filename: string | null): string => {
    if (filename === null) return 'plaintext';
    const ext = filename.split('.').pop() || '';
    return fileExtensionToLanguageMap[ext] || 'plaintext'; // Default to plaintext
  };

  return (
    <div style={{ flex: 1 }}>
      <Box>
        {fileState.fileType === 'image' ? (
          <img
            src={fileState.fileContent as string}
            alt="Select a file"
            style={{ maxWidth: '100%', maxHeight: '500px' }}
          />
        ) : (
          // <Box sx={{ position: 'absolute', right:0, top:0 }}>
          <Box sx={{ position: 'relative', height: '100%', width: '100%' }}>
            {/* TODO only show if file  */}

            {fileState.fileType && (
              <Stack
                direction="row"
                spacing={2}
                style={{
                  padding: '12px',
                  display: 'flex',
                  justifyContent: 'flex-start',
                  // TODO grey to match monaco backgroundColor: 'black',
                  // position: 'absolute', right:0, top:40
                }}
              >
                <Typography
                  sx={{
                    paddingTop: '4px',
                    color: numberOfErrors > 0 ? 'error.main' : 'text.hint',
                    ...titleSxProps,
                  }}
                >
                  {path.basename(fileState.selectedFile ?? '')}
                  {numberOfErrors > 0 ? ` (${numberOfErrors})` : ''}
                </Typography>

                <ButtonModalCancelUi onClick={handleCancel}>
                  Close
                </ButtonModalCancelUi>
                <ButtonModalCancelUi
                  disabled={!isSavable}
                  onClick={() => ask('save')}
                >
                  Save
                </ButtonModalCancelUi>
              </Stack>
            )}
            <Editor
              height="80vh"
              language={getLanguageFromFilename(fileState.selectedFile)}
              theme={monacoEditorTheme}
              value={editorContent}
              onMount={(editor, monacoInstance) => {
                setEditorRef(editor);
                setMonacoRef(monacoInstance);
                decorationsRef.current = editor.createDecorationsCollection([]);
              }}
              onChange={(newContent: string | undefined) => {
                const content = newContent ?? '';
                setDraft(content === saved ? undefined : content);
              }}
            />
          </Box>
        )}
      </Box>
    </div>
  );
}
