import { openSlide } from '../../../../../state/store/courseBuilderReducer';
import { SlidePreview } from '../../../../../features/changes/SlideComparison';
import { readingLayout } from '@rapid-cmi5/ui';
import { useDispatch, useSelector } from 'react-redux';
import type * as monaco from 'monaco-editor';
import { useCallback, useState, useEffect, useRef, useContext } from 'react';
import { Box, Typography } from '@mui/material';
import {
  RepoState,
  setFileContent,
  setSelectedFile,
} from '../../../../../state/store/repoManagerReducer';
import { RootState, AppDispatch } from '../../../../../state/store/store';
import { useAskBeforeUnload } from '../../../../../services/storage/useAskBeforeUnload';
import { useFileStep } from '../../../../../app/leaveStep';
import { registerUnsavedText } from '../../../../../services/storage/unsavedText';
import saveAs from 'file-saver';
import { ArrowLeft, Copy, Download, FolderOpen, Save, X } from 'lucide-react';
import {
  EmptyState,
  ToolButton,
  ToolbarButton,
  useToaster,
  TextEditorContext,
} from '@rapid-cmi5/ui';

/* Icons */
import { Stack, useTheme } from '@mui/system';
import path from 'path-browserify';
import { validateMarkdownDirectives } from '@rapid-cmi5/cmi5-build-common';
import { parseConflictBlocksFromModel } from './mergeConflictHelpers';
import { GitContext } from '../../../../../state/session/GitContext';

interface FileActions {
  onBack?: () => void;
}

export default function ViewFile({ onBack }: FileActions) {
  const { fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  const slide = useSelector(openSlide);
  const { readVersion } = useContext(GitContext);
  if (!fileState.selectedFile && slide?.content && onBack) {
    return (
      <Stack sx={{ minHeight: '100%' }}>
        <Stack
          direction="row"
          alignItems="center"
          gap={1}
          sx={{ px: 1.5, py: 0.75 }}
        >
          <ToolbarButton
            label="Back to slide"
            Icon={ArrowLeft}
            onClick={onBack}
          />
          <Typography variant="body2" color="text.secondary">
            Read-only preview
          </Typography>
        </Stack>
        <Box
          component="article"
          aria-label="Current slide"
          sx={{
            mx: 'auto',
            ...readingLayout.preview,
            maxWidth: readingLayout.proseWidth,
            width: '100%',
            overflowWrap: 'anywhere',
            overflowX: 'auto',
            p: 3,
          }}
        >
          <SlidePreview
            slide={{
              version: 'current',
              path: slide.filepath,
              text: slide.content,
            }}
            readFile={readVersion}
          />
        </Box>
      </Stack>
    );
  }
  if (!fileState.selectedFile || !fileState.fileType)
    return (
      <EmptyState
        Icon={FolderOpen}
        title={
          fileState.selectedFile ? 'Opening file…' : 'Choose a project file'
        }
        hint={
          fileState.selectedFile
            ? undefined
            : 'Select a slide to edit its Markdown or open a project file to inspect it.'
        }
        action={
          onBack && (
            <ToolbarButton
              Icon={ArrowLeft}
              label="Back to slide"
              variant="outlined"
              onClick={onBack}
            />
          )
        }
      />
    );
  return (
    <OpenFile
      key={fileState.selectedFile}
      fileState={fileState}
      onBack={onBack}
    />
  );
}

function OpenFile({
  fileState,
  onBack,
}: Pick<RepoState, 'fileState'> & FileActions) {
  const toast = useToaster();
  const [position, setPosition] = useState({ lineNumber: 1, column: 1 });
  const isChangingFiles = useSelector(
    (state: RootState) => state.courseBuilder.isChangingFiles,
  );
  const { handleUpdateFile, readVersion } = useContext(GitContext);

  const Editor = useContext(TextEditorContext);
  const dispatch = useDispatch<AppDispatch>();
  const theme = useTheme();
  const [monacoEditorTheme, setMonacoEditorTheme] = useState(
    theme.palette.mode === 'light' ? 'light' : 'vs-dark',
  );

  const ask = useFileStep();
  const { selectedFile, fileContent, fileType } = fileState;
  const editable = fileType && fileType !== 'image' && fileType !== 'binary';
  const [draft, setDraft] = useState<string>();
  const saved = typeof fileContent === 'string' ? fileContent : '';
  // A text that is in the file is not a draft, also when a step after its save failed.
  if (draft === saved) setDraft(undefined);
  const editorContent = draft ?? saved;
  const isSavable = draft !== undefined;
  const [numberOfErrors, setNumberOfErrors] = useState(0);
  const [monacoRef, setMonacoRef] = useState<typeof monaco | null>(null);
  const [editorRef, setEditorRef] =
    useState<monaco.editor.IStandaloneCodeEditor | null>(null);
  useEffect(() => {
    if (!editorRef) return;
    const cursor = editorRef.onDidChangeCursorPosition(({ position }) =>
      setPosition(position),
    );
    return () => cursor.dispose();
  }, [editorRef]);

  const validateEditorContent = useCallback(
    (content: string) => {
      if (!fileState.selectedFile?.endsWith('.md')) return;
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
    if (!editorRef || !monacoRef) return;
    const blocks = parseConflictBlocksFromModel(editorContent);
    const decos: monaco.editor.IModelDeltaDecoration[] = [];

    for (const b of blocks) {
      if (b.right_start && b.right_end) {
        decos.push({
          range: new monacoRef.Range(b.right_start, 1, b.right_end + 1, 1),
          options: {
            isWholeLine: true,
            className: 'mergeRight',
            stickiness:
              monacoRef.editor.TrackedRangeStickiness
                .NeverGrowsWhenTypingAtEdges,
          },
        });
      }
      if (b.left_start && b.left_end) {
        decos.push({
          range: new monacoRef.Range(b.left_start - 1, 1, b.left_end, 1),
          options: {
            isWholeLine: true,
            className: 'mergeLeft',
            stickiness:
              monacoRef.editor.TrackedRangeStickiness
                .NeverGrowsWhenTypingAtEdges,
          },
        });
      }
    }

    decorationsRef.current?.set(decos);
  }, [editorRef, editorContent, monacoRef]);

  useAskBeforeUnload(isSavable);
  useEffect(() => {
    if (!selectedFile || !editable) return;
    return registerUnsavedText({
      isUnsaved: () => isSavable,
      texts: () => [{ name: selectedFile, text: editorContent, isOpen: true }],
      file: {
        discard: () => setDraft(undefined),
        save: () => handleUpdateFile(selectedFile, editorContent),
      },
    });
  }, [editorContent, editable, handleUpdateFile, isSavable, selectedFile]);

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

  const name = path.basename(selectedFile ?? '');
  const markdown = editable && name.endsWith('.md');
  const download = async () => {
    if (!selectedFile) return;
    try {
      if (draft !== undefined) {
        saveAs(new Blob([draft], { type: 'text/plain;charset=utf-8' }), name);
        return;
      }
      const bytes = await readVersion('current', selectedFile);
      if (!bytes) throw new Error('File unavailable');
      saveAs(
        new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }),
        name,
      );
    } catch {
      toast({ message: 'Could not download the file.', severity: 'error' });
    }
  };
  const image = fileType === 'image';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(editorContent);
      toast({ message: 'Text copied.', severity: 'success' });
    } catch {
      toast({
        message:
          'Could not copy the file. Select the text and copy it with your keyboard.',
        severity: 'error',
      });
    }
  };

  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Stack
        direction="row"
        alignItems="center"
        useFlexGap
        flexWrap="wrap"
        gap={0.5}
        sx={{ px: 1.5, py: 0.75 }}
      >
        {onBack && (
          <ToolbarButton
            label="Back to slide"
            Icon={ArrowLeft}
            onClick={onBack}
          />
        )}
        <Typography
          variant="subtitle2"
          component="span"
          title={selectedFile ?? undefined}
          color={numberOfErrors ? 'error' : 'text.primary'}
          sx={{ flex: '1 1 auto', overflowWrap: 'anywhere' }}
        >
          {name}
          {numberOfErrors ? ' (' + numberOfErrors + ')' : ''}
        </Typography>
        {editable && (
          <ToolButton
            label={markdown ? 'Copy Markdown' : 'Copy text'}
            Icon={Copy}
            onClick={copy}
          />
        )}
        <ToolButton
          label={markdown ? 'Download Markdown' : 'Download file'}
          Icon={Download}
          onClick={download}
        />
        {editable && (
          <ToolbarButton
            label="Save"
            Icon={Save}
            variant="tinted"
            disabled={!isSavable}
            onClick={() => ask('save')}
          />
        )}
        <ToolButton label="Close" Icon={X} onClick={handleCancel} />
      </Stack>
      {image ? (
        <Box
          component="img"
          src={saved}
          alt={name}
          sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
        />
      ) : !editable ? (
        <EmptyState
          Icon={Download}
          title="Preview unavailable"
          hint="Download this file to open it in another app."
        />
      ) : (
        <>
          <Box sx={{ flex: 1, minHeight: 0 }}>
            <Editor
              height="100%"
              language={getLanguageFromFilename(fileState.selectedFile)}
              theme={monacoEditorTheme}
              value={editorContent}
              onMount={(editor, monacoInstance) => {
                setEditorRef(editor);
                setMonacoRef(monacoInstance);
                decorationsRef.current = editor.createDecorationsCollection([]);
              }}
              options={{
                readOnly: isChangingFiles,
                automaticLayout: true,
                stickyScroll: { enabled: false },
              }}
              onChange={(newContent: string | undefined) => {
                // A text that is replaced while read-only is reported as typed.
                if (isChangingFiles) return;
                setDraft(newContent ?? '');
              }}
            />
          </Box>
          <Stack
            direction="row"
            justifyContent="space-between"
            sx={{ px: 2, py: 1 }}
          >
            <Typography variant="caption">
              {isSavable ? 'Unsaved changes' : markdown ? 'Markdown' : name}
            </Typography>
            <Typography variant="caption">
              Line {position.lineNumber}, Column {position.column}
            </Typography>
          </Stack>
        </>
      )}
    </Stack>
  );
}
