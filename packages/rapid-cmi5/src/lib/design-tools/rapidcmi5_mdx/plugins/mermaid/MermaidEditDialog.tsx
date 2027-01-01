import {
  codeSearchLabels,
  diagramPane,
  DiagramLoadNotice,
  EditorIcon,
  MermaidDiagram,
  MermaidEditDialogProps,
  parseMermaid,
  mermaidErrorLocation,
  ModalDialog,
  FieldLabel,
} from '@rapid-cmi5/ui';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Stack, Typography, useTheme } from '@mui/material';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { githubDark, githubLight } from '@uiw/codemirror-theme-github';
import { mermaid as mermaidLanguage } from 'codemirror-lang-mermaid';
import { useAskBeforeUnload } from '../../../../services/storage/useAskBeforeUnload';

/** wait for a pause in typing before parsing / re-rendering the preview */
const PREVIEW_DEBOUNCE_MS = 400;

type CheckState =
  | { status: 'checking' }
  | { status: 'valid' }
  | { status: 'unavailable' }
  | { status: 'invalid'; message: string; source: string };

function DiagramError({
  message,
  source,
}: {
  message: string;
  source: string;
}) {
  const { number, text } = mermaidErrorLocation(source, message);
  return (
    <Alert severity="error" role="alert" sx={{ overflowWrap: 'anywhere' }}>
      {number
        ? `Check for missing brackets or arrows at or before line ${number}.`
        : 'Check the diagram type and the spelling on the first line.'}
      {text && (
        <Typography
          component="pre"
          variant="body2"
          sx={{ whiteSpace: 'pre-wrap' }}
        >
          {text}
        </Typography>
      )}
      <details>
        <summary>Show details</summary>
        <Typography
          component="pre"
          variant="body2"
          sx={{ m: 0, whiteSpace: 'pre-wrap' }}
        >
          {message}
        </Typography>
      </details>
    </Alert>
  );
}

/**
 * Edit a mermaid diagram's source with a live preview.
 *
 * The preview keeps the last version that parsed, so a half-typed line
 * doesn't flash an error card on every keystroke. Saving an invalid diagram
 * is allowed (authors may save work in progress) but warned about.
 */
export function MermaidEditDialog({
  code,
  onSave,
  onClose,
}: MermaidEditDialogProps) {
  const [draft, setDraft] = useState(code);
  const [lastValid, setLastValid] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckState>({ status: 'checking' });

  useEffect(() => {
    // keep showing the previous result until this check finishes, so the
    // error message doesn't flicker while typing
    let cancelled = false;
    const timer = setTimeout(() => {
      parseMermaid(draft)
        .then((message) => {
          if (cancelled) return;
          if (message === null) {
            setCheck({ status: 'valid' });
            setLastValid(draft);
          } else {
            setCheck({ status: 'invalid', message, source: draft });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCheck({ status: 'unavailable' });
          }
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draft]);

  const isDirty = draft !== code;
  useAskBeforeUnload(isDirty);
  const isInvalid = check.status === 'invalid';
  const showPrevious = isInvalid || check.status === 'unavailable';

  return (
    <ModalDialog
      inset
      title="Edit diagram"
      maxWidth="lg"
      buttons={['Cancel', isInvalid ? 'Save anyway' : 'Save']}
      disableSubmit={!isDirty}
      handleAction={(index) => {
        if (index === 0) onClose();
        else onSave(draft);
      }}
      dialogProps={{
        open: true,
        fullWidth: true,
        onClose: (_event, reason) => {
          if (reason === 'backdropClick' && isDirty) return;
          onClose();
        },
        onKeyDown: (event) => event.stopPropagation(),
      }}
      actionStart={
        isInvalid && (
          <Stack
            direction="row"
            spacing={1}
            sx={{
              flex: diagramPane,
              alignItems: 'center',
              color: 'warning.main',
            }}
          >
            <EditorIcon as={TriangleAlert} small />
            <Typography variant="body2">
              This diagram has an error. You can still save it, but learners
              will see an error instead of the diagram until it's fixed.
            </Typography>
          </Stack>
        )
      }
    >
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
        <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }}>
          <FieldLabel>Mermaid source</FieldLabel>
          <MermaidSourceEditor initialCode={code} onChange={setDraft} />
          {check.status === 'unavailable' ? (
            <DiagramLoadNotice inEditor />
          ) : isInvalid ? (
            <DiagramError source={check.source} message={check.message} />
          ) : (
            <Typography
              variant="body2"
              color={
                check.status === 'valid' ? 'success.main' : 'text.secondary'
              }
            >
              {check.status === 'valid' ? 'Valid diagram' : 'Checking…'}
            </Typography>
          )}
        </Stack>

        <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }}>
          <FieldLabel>Preview</FieldLabel>
          <Box
            sx={{
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              minHeight: 300,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {showPrevious && lastValid !== null && (
              <Alert severity="warning" sx={{ borderRadius: 0 }}>
                Showing the last version that worked
              </Alert>
            )}
            <Box
              sx={{
                flexGrow: 1,
                p: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: showPrevious ? 0.45 : 1,
              }}
            >
              {lastValid !== null ? (
                <Box sx={{ width: '100%' }}>
                  <MermaidDiagram code={lastValid} inEditor />
                </Box>
              ) : (
                isInvalid && (
                  <Typography variant="body2" color="text.secondary">
                    Fix the error to see a preview
                  </Typography>
                )
              )}
            </Box>
          </Box>
          <Typography variant="caption" color="text.secondary">
            The preview updates when you stop typing.
          </Typography>
        </Stack>
      </Stack>
    </ModalDialog>
  );
}

const themeCompartment = new Compartment();

/**
 * CodeMirror instance for the dialog. Kept as its own component so its ref
 * exists when the effect runs (Dialog content mounts after the portal).
 * Uncontrolled: initialCode seeds it once, edits flow out through onChange.
 */
function MermaidSourceEditor({
  initialCode,
  onChange,
}: {
  initialCode: string;
  onChange: (code: string) => void;
}) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const muiTheme = useTheme();
  const isDark = muiTheme.palette.mode === 'dark';

  useEffect(() => {
    const parent = elRef.current;
    if (!parent) return;
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initialCode,
        extensions: [
          codeSearchLabels,
          basicSetup,
          mermaidLanguage(),
          themeCompartment.of(isDark ? githubDark : githubLight),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Mermaid source' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    view.focus();
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // created once; initialCode only seeds the document
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.reconfigure(isDark ? githubDark : githubLight),
    });
  }, [isDark]);

  return (
    <Box
      ref={elRef}
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        '& .cm-editor': { minHeight: 300, maxHeight: '55vh' },
        '& .cm-scroller': { fontFamily: 'monospace' },
      }}
    />
  );
}
