import type { HistoryState } from '@lexical/react/LexicalHistoryPlugin.js';
import {
  Cell,
  NodeRef,
  ToMarkdownExtension,
  ToMarkdownOptions,
} from '@mdxeditor/editor';
import type { RootNode } from 'lexical';
import type { Extension } from 'mdast-util-from-markdown';

// The editor exports these, but its types leave them out.
declare module '@mdxeditor/editor' {
  export const historyState$: NodeRef<HistoryState>;
  export const mdastExtensions$: NodeRef<(Extension | Extension[])[]>;
  export const toMarkdownExtensions$: NodeRef<ToMarkdownExtension[]>;
  export const toMarkdownOptions$: NodeRef<ToMarkdownOptions>;
  export function importMarkdownToLexical(options: {
    root: RootNode;
    markdown: string;
    visitors: unknown[];
    syntaxExtensions: unknown[];
    mdastExtensions: unknown[];
    jsxComponentDescriptors: unknown[];
    directiveDescriptors: unknown[];
    codeBlockEditorDescriptors: unknown[];
  }): void;
}

/** The title of the open slide, for the messages about it. */
export const slideTitle$ = Cell('');

/** Why the last edits of the open slide cannot be written as Markdown. */
export const editError$ = Cell<string | null>(null);

/** Counts the opened slides, so that no source editor is kept for the next. */
export const openedSlides$ = Cell(0);
