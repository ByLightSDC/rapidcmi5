import { REDO_COMMAND, UNDO_COMMAND } from 'lexical';
import { historyState$ as fieldHistory$ } from '../history/vars';
import { isSection } from '../shared/useNestedFieldCapture';
import { looksLikeMermaid } from './mermaidSource';
import {
  useCodeBlock,
  codeHistory,
  codeTools,
  restoreCode,
} from './codeHistory';
import { useCellValues } from '@mdxeditor/gurx';
import React, { useEffect, useMemo, useState } from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { closeCompletion } from '@codemirror/autocomplete';
import { EditorView, lineNumbers } from '@codemirror/view';
import { githubLight, githubDark } from '@uiw/codemirror-theme-github';
import { minimalSetup } from 'codemirror';
import {
  CodeBlockEditorProps,
  historyState$,
  codeMirrorAutoLoadLanguageSupport$,
  readOnly$,
} from '@mdxeditor/editor';
import { useCodeMirrorRef } from './useCodeMirrorRef';
import { ComboBoxSelectorUi } from '../../../../inputs/selectors/selectors';
import {
  codeLanguage,
  languageLabel,
  languageOptions,
  languageNames,
  matchesLanguage,
} from './vars';
import DeleteIconButton from '../../components/DeleteIconButton';
import { ListOrdered, Workflow, WrapText } from 'lucide-react';
import {
  ToolButton,
  ToolbarButton,
} from '../../../../inputs/buttons/ToolButton';
import { useToaster } from '../../../../utility/useToaster';
import { editorInPlayback$ } from '../../state/vars';
import { Box, Tooltip, useTheme } from '@mui/material';
import { CodeBlockFrame } from './CodeBlockFrame';
import { blockLayout } from '../../../../styles/theme/blocks';
import { codeMirrorExtensions$ } from '.';
const themeCompartment = new Compartment();
const wrapCompartment = new Compartment();

const access = new Compartment();

// A read only state alone still presents an editable textbox to screen readers.
function codeAccess(locked: boolean, tools: Extension) {
  return locked
    ? [
        // The player and Preview omit folding and completion controls.
        minimalSetup,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({
          tabindex: '-1',
          'aria-roledescription': 'code block',
        }),
      ]
    : tools;
}

export const CodeMirrorEditor = ({
  language,
  nodeKey,
  code,
  focusEmitter,
}: CodeBlockEditorProps) => {
  const { parentEditor, lexicalNode, changeLanguage } = useCodeBlock();

  const [readOnly, codeMirrorExtensions, autoLoadLanguageSupport, isPlayback] =
    useCellValues(
      readOnly$,
      codeMirrorExtensions$,
      codeMirrorAutoLoadLanguageSupport$,
      editorInPlayback$,
    );

  const codeMirrorRef = useCodeMirrorRef(
    nodeKey,
    'codeblock',
    language,
    focusEmitter,
  );
  const [history] = useCellValues(
    isSection(parentEditor) ? fieldHistory$ : historyState$,
  );
  const editorViewRef = React.useRef<EditorView | null>(null);
  const elRef = React.useRef<HTMLDivElement | null>(null);

  const latestCode = React.useRef(code);
  React.useLayoutEffect(() => {
    latestCode.current = code;
    const view = editorViewRef.current;
    if (view) restoreCode(view, lexicalNode);
  }, [code, lexicalNode]);

  codeMirrorRef.current = {
    getCodemirror: () => editorViewRef.current,
  };

  const muiTheme = useTheme();
  const displayToaster = useToaster();
  const [languageOpen, setLanguageOpen] = useState(false);
  const [numbered, setNumbered] = useState(true);
  const [wrapped, setWrapped] = useState(true);
  const wrap = React.useRef(true);

  const toggleWrap = () => {
    wrap.current = !wrap.current;
    setWrapped(wrap.current);
    editorViewRef.current?.dispatch({
      effects: wrapCompartment.reconfigure(
        wrap.current ? EditorView.lineWrapping : [],
      ),
    });
  };

  const tools = useMemo(
    () => [codeTools, codeHistory(parentEditor, nodeKey, history)],
    [parentEditor, nodeKey, history],
  );
  const locked = React.useRef(readOnly || isPlayback);
  // Reconfigure the existing view so Preview preserves the undo history.
  useEffect(() => {
    locked.current = readOnly || isPlayback;
    const view = editorViewRef.current;
    // A pending completion needs its state until the timer is cancelled.
    if (view && locked.current) closeCompletion(view);
    view?.dispatch({
      effects: access.reconfigure(codeAccess(locked.current, tools)),
    });
  }, [readOnly, isPlayback, tools]);

  /**
   * delete mdast node
   */
  const onDelete = (event?: MouseEvent) => {
    event?.stopImmediatePropagation();
    parentEditor.update(() => {
      lexicalNode.remove();
    });
  };

  /**
   * Create Editor with extensions passed to editor
   */
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const cmTheme = muiTheme.palette.mode === 'dark' ? githubDark : githubLight;
    let disposed = false;
    const createEditor = async () => {
      const extensions = [
        ...codeMirrorExtensions,
        themeCompartment.of(cmTheme),
        lineNumbers(),
      ];
      if (language !== '' && autoLoadLanguageSupport) {
        const languageData = codeLanguage(language);
        if (languageData) {
          try {
            const languageSupport = await languageData.load();
            extensions.push(languageSupport.extension);
          } catch (e) {
            console.warn('failed to load language support for', language);
          }
        }
      }
      if (disposed) return;
      extensions.push(
        access.of(codeAccess(locked.current, tools)),
        wrapCompartment.of(wrap.current ? EditorView.lineWrapping : []),
      );
      el.innerHTML = '';
      editorViewRef.current = new EditorView({
        parent: el,
        state: EditorState.create({ doc: latestCode.current, extensions }),
      });

      el.addEventListener('keydown', stopPropagationHandler);
    };
    createEditor().catch((error: unknown) => {
      if (!disposed) {
        console.error('Could not open code block.', error);
        displayToaster({
          severity: 'error',
          message:
            'Could not open the code block. You can still edit the Markdown.',
        });
      }
    });
    return () => {
      disposed = true;
      editorViewRef.current?.destroy();
      editorViewRef.current = null;
      el.removeEventListener('keydown', stopPropagationHandler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, tools]);

  /**
   * Switch Themes
   */
  useEffect(() => {
    const cmTheme = muiTheme.palette.mode === 'dark' ? githubDark : githubLight;
    if (editorViewRef.current) {
      editorViewRef.current.dispatch({
        effects: themeCompartment.reconfigure(cmTheme),
      });
    }
  }, [muiTheme.palette.mode]);

  return (
    <CodeBlockFrame
      code={code}
      language={language}
      tools={
        !isPlayback &&
        !readOnly && (
          <Box sx={{ ...blockLayout.codeTools, display: 'contents' }}>
            <Tooltip title={languageOpen ? '' : 'Code language'} describeChild>
              <Box
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (
                    languageOpen ||
                    event.altKey ||
                    !(event.ctrlKey || event.metaKey)
                  )
                    return;
                  const key = event.key.toLowerCase();
                  if (key !== 'z' && key !== 'y') return;
                  event.preventDefault();
                  parentEditor.dispatchCommand(
                    key === 'y' || event.shiftKey ? REDO_COMMAND : UNDO_COMMAND,
                    undefined,
                  );
                }}
                sx={{ minWidth: 0, mr: 'auto', maxWidth: '100%' }}
              >
                <ComboBoxSelectorUi
                  defaultValue={languageLabel(language)}
                  inputProps={{ 'aria-label': 'Code language' }}
                  options={languageNames}
                  autocompleteProps={{
                    autoHighlight: true,
                    disableClearable: true,
                  }}
                  onDropdownChange={setLanguageOpen}
                  matchesOption={matchesLanguage}
                  listMaxHeight={blockLayout.languageListHeight}
                  sxProps={blockLayout.language}
                  onSelect={(name: string) => {
                    if (name === languageLabel(language)) return;
                    const choice = languageOptions.find(
                      (item) => item.label === name,
                    );
                    if (choice) changeLanguage(choice.value);
                  }}
                />
              </Box>
            </Tooltip>
            {looksLikeMermaid(code, language) && (
              <ToolbarButton
                size="small"
                Icon={Workflow}
                label="Show as diagram"
                onKeyDown={(event) => event.stopPropagation()}
                onClick={() => changeLanguage('mermaid')}
              />
            )}
            <ToolButton
              compact
              Icon={ListOrdered}
              label="Line numbers"
              pressed={numbered}
              onClick={() => setNumbered(!numbered)}
            />
            <ToolButton
              compact
              Icon={WrapText}
              label="Wrap lines"
              pressed={wrapped}
              onClick={toggleWrap}
            />
            <DeleteIconButton blockKey={nodeKey} onDelete={onDelete} />
          </Box>
        )
      }
    >
      <Box
        className="codeMirrorWrapper"
        sx={{
          bgcolor: 'var(--rc-outline)',
          padding: 'var(--rc-learner-code-inset)',
          '& .cm-editor, & .cm-gutters, & .cm-activeLineGutter, & .cm-activeLine':
            {
              backgroundColor: 'transparent',
            },
          '& .cm-scroller': {
            fontSize: 'var(--rc-learner-code-text)',
            lineHeight: 'var(--rc-learner-code-line)',
            letterSpacing: 'normal',
          },
          '& .cm-gutters': { color: 'var(--rc-muted)' },
          '& .cm-lineNumbers':
            numbered || isPlayback ? {} : { width: 0, visibility: 'hidden' },
        }}
      >
        <div ref={elRef} />
      </Box>
    </CodeBlockFrame>
  );
};
function stopPropagationHandler(this: HTMLDivElement, ev: KeyboardEvent) {
  ev.stopPropagation();
}
