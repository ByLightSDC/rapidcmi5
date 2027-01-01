import { useEffect, useRef } from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { Box, styled, useTheme, type PaletteMode } from '@mui/material';
import { githubDark, githubLight } from '@uiw/codemirror-theme-github';
import { minimalSetup } from 'codemirror';
import { CodeBlockFrame } from './CodeBlockFrame';
import { codeLanguage } from './vars';

/** The look of code, which is the same on a slide and in a question. */
export const CodeSurface = styled(Box)(({ theme }) => ({
  backgroundColor: 'var(--rc-outline)',
  padding: 'var(--rc-learner-code-inset)',
  // A question is a heading, and its code is not.
  fontWeight: theme.typography.fontWeightRegular,
  '& .cm-editor, & .cm-gutters, & .cm-activeLineGutter, & .cm-activeLine': {
    backgroundColor: 'transparent',
  },
  '& .cm-scroller': {
    fontSize: 'var(--rc-learner-code-text)',
    lineHeight: 'var(--rc-learner-code-line)',
    letterSpacing: 'normal',
  },
  '& .cm-gutters': { color: 'var(--rc-muted)' },
}));

export const codeTheme = (mode: PaletteMode) =>
  mode === 'dark' ? githubDark : githubLight;

export async function languageSupport(language: string): Promise<Extension> {
  try {
    return (await codeLanguage(language)?.load())?.extension ?? [];
  } catch {
    console.warn('failed to load language support for', language);
    return [];
  }
}

// A read only state alone still presents an editable textbox to screen readers.
export const lockedCode: Extension = [
  // The player and Preview omit folding and completion controls.
  minimalSetup,
  EditorState.readOnly.of(true),
  EditorView.editable.of(false),
  EditorView.contentAttributes.of({
    tabindex: '-1',
    'aria-roledescription': 'code block',
  }),
];

/** Code that a learner reads outside the text of a slide, such as in a question. */
export function CodeText({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const { mode } = useTheme().palette;
  useEffect(() => {
    if (!parent.current) return;
    const colours = new Compartment();
    const view = new EditorView({
      parent: parent.current,
      doc: code,
      extensions: [
        codeTheme(mode),
        lineNumbers(),
        colours.of([]),
        lockedCode,
        EditorView.lineWrapping,
      ],
    });
    let closed = false;
    languageSupport(language).then((support) => {
      if (!closed) view.dispatch({ effects: colours.reconfigure(support) });
    });
    return () => {
      closed = true;
      view.destroy();
    };
  }, [code, language, mode]);
  return (
    <CodeBlockFrame code={code} language={language}>
      <CodeSurface className="codeMirrorWrapper" ref={parent} />
    </CodeBlockFrame>
  );
}
