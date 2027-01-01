import { EditorState } from '@codemirror/state';
import { languages } from '@codemirror/language-data';
import { langNames } from '@uiw/codemirror-extensions-langs';

export const codeSearchLabels = EditorState.phrases.of({
  regexp: 'Regular expression',
  'by word': 'Whole words',
});

const blackList = ['brainfuck'];

export const languageList = [...langNames]
  .sort()
  .reduce((acc: Record<string, string>, key: string) => {
    if (blackList.includes(key)) {
      return acc;
    }
    acc[key] = key;
    return acc;
  }, {});

// These keys are written only when an author picks a different language.
const common = [
  'text',
  'mermaid',
  'js',
  'ts',
  'py',
  'html',
  'css',
  'json',
  'sql',
  'sh',
  'java',
  'c',
  'cpp',
  'cs',
  'go',
  'rs',
  'php',
  'rb',
  'md',
  'xml',
  'yaml',
  'ps1',
];
const extraNames = new Map([
  ['text', 'Plain text'],
  ['mermaid', 'Mermaid diagram'],
  ['nix', 'Nix'],
  ['solidity', 'Solidity'],
  ['svelte', 'Svelte'],
]);

export function codeLanguage(value: string) {
  // CodeMirror also treats the plain text fence as an extension of LaTeX.
  if (value === 'text') return;
  const key = value.toLowerCase();
  return languages.find(
    (language) =>
      language.alias.includes(key) || language.extensions.includes(value),
  );
}

export function languageLabel(value: string) {
  if (!value) return 'Plain text';
  const name = codeLanguage(value)?.name;
  if (name && !blackList.includes(name.toLowerCase())) return name;
  return extraNames.get(value) ?? value;
}

const choices = new Map<string, { value: string; aliases: string[] }>();
for (const key of [...common, ...Object.keys(languageList)]) {
  const language = codeLanguage(key);
  if (language && blackList.includes(language.name.toLowerCase())) continue;
  const name = language?.name ?? languageLabel(key);
  if (choices.has(name)) continue;
  const primary = language?.extensions[0];
  const preferred =
    primary && languageList[primary] && languageLabel(primary) === name;
  const value = !common.includes(key) && preferred ? primary : key;
  choices.set(name, {
    value,
    aliases: [
      ...(language?.alias ?? []),
      ...(language?.extensions ?? []),
      key,
    ].map((alias) => alias.toLowerCase()),
  });
}

const labels = [...choices.keys()];
export const languageNames = [
  ...labels.slice(0, common.length),
  ...labels.slice(common.length).sort((a, b) => a.localeCompare(b)),
];

export const languageOptions = languageNames.map((label) => ({
  label,
  value: choices.get(label)?.value ?? label,
}));

export function matchesLanguage(name: string, input: string) {
  const query = input.trim().toLowerCase().replace(/^\./, '');
  return (
    name.toLowerCase().includes(query) ||
    choices.get(name)?.aliases.includes(query) === true
  );
}
