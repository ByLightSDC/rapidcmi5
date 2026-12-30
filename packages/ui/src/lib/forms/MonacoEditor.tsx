import {
  Editor as DefaultEditor,
  type EditorProps,
} from '@monaco-editor/react';
import Box from '@mui/material/Box';
import { useTheme } from '@mui/system';
import { createContext, useContext, type ComponentType } from 'react';

export type TextEditorProps = Pick<
  EditorProps,
  'height' | 'language' | 'theme' | 'value' | 'options' | 'onMount'
> & {
  onChange?: (value: string | undefined) => void;
  onBlur?: () => void;
};

export const TextEditorContext =
  createContext<ComponentType<TextEditorProps>>(DefaultEditor);

export const runtimeToMonacoLanguage: Record<string, string> = {
  nodejs: 'javascript',
  node: 'javascript',
  'node.js': 'javascript',
  javascript: 'javascript',
  js: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  python3: 'python',
  python2: 'python',
  python: 'python',
  py: 'python',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  csharp: 'csharp',
  'c#': 'csharp',
  dotnet: 'csharp',
  go: 'go',
  golang: 'go',
  ruby: 'ruby',
  rb: 'ruby',
  php: 'php',
  rust: 'rust',
  kotlin: 'kotlin',
  swift: 'swift',
  bash: 'shell',
  sh: 'shell',
  shell: 'shell',
  sql: 'sql',
  html: 'html',
  css: 'css',
  json: 'json',
  xml: 'xml',
  markdown: 'markdown',
  md: 'markdown',
};

export const resolveMonacoLanguage = (lang: string): string =>
  runtimeToMonacoLanguage[lang.toLowerCase()] ?? lang.toLowerCase();

export type tMonacoEditorProps = {
  value?: string;
  onChange?: (value: string | undefined) => void;
  onBlur?: () => void;
  language?: string;
  readOnly?: boolean;
  disabled?: boolean;
  height?: string | number;
  error?: boolean;
  ariaLabel?: string;
  /** Is called when the text editor is on screen, and never for plain text. */
  onMount?: () => void;
};

export function MonacoEditor({
  value = '',
  onChange,
  onBlur,
  language = 'javascript',
  readOnly = false,
  disabled = false,
  height = 200,
  error = false,
  ariaLabel,
  onMount,
}: tMonacoEditorProps) {
  const theme = useTheme();
  const monacoTheme = theme.palette.mode === 'light' ? 'light' : 'vs-dark';
  const Editor = useContext(TextEditorContext);
  const resolvedLanguage = resolveMonacoLanguage(language);

  return (
    <Box
      sx={{
        height: height === '100%' ? height : undefined,
        boxSizing: 'border-box',
        border: 1,
        borderColor: error ? 'error.main' : 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        '&:focus-within': {
          borderColor: error ? 'error.main' : 'primary.main',
          borderWidth: 2,
        },
      }}
    >
      <Editor
        height={height}
        language={resolvedLanguage}
        theme={monacoTheme}
        value={value}
        options={{
          ariaLabel,
          readOnly: readOnly || disabled,
          fixedOverflowWidgets: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: 'on',
          fontSize: 13,
          lineNumbers: 'on',
          tabSize: 2,
        }}
        onChange={onChange}
        onBlur={onBlur}
        onMount={(editor) => {
          if (onBlur) {
            editor.onDidBlurEditorWidget(onBlur);
          }
          onMount?.();
        }}
      />
    </Box>
  );
}

export default MonacoEditor;
