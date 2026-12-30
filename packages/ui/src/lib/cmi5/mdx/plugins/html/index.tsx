import {
  realmPlugin,
  readOnly$,
  addActivePlugin$,
  addComposerChild$,
  addNestedEditorChild$,
  addMdastExtension$,
  syntaxExtensions$,
  addExportVisitor$,
  addLexicalNode$,
  GenericHTMLNode,
  addImportVisitor$,
  addToMarkdownExtension$,
} from '@mdxeditor/editor';
import { mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import type { Html, Nodes, Paragraph, PhrasingContent, Parents } from 'mdast';
import { defaultHandlers } from 'mdast-util-to-markdown';

import {
  CommentNode,
  CommentPaste,
  exportComment,
  exportCommentSpace,
  importComment,
} from './CommentNode';
import { commentFromMarkdown, withCommentLines } from './comment';
import { EditorHTMLNode, editorHtmlReplacement } from './EditorHTMLNode';
import { LexicalIFrameVisitor } from './LexicalIFrameVisitor';
import { MdastIFrameVisitor } from './MdastIFrameVisitor';
import { LexicalGenericHtmlVisitor } from './LexicalGenericHtmlVisitor';
import { MdastGenericHtmlVisitor } from './MdastGenericHtmlVisitor';
import { createRawHtmlVisitor } from './MdastRawHtmlVisitor';
import { escapeLineBreaks, escapeWhitespace } from './attributeWhitespace';

const isComment = (node: PhrasingContent) =>
  node.type === 'html' && node.value.startsWith('<!--');

function hasWordsAfter(children: PhrasingContent[], index: number) {
  for (let i = index + 1; i < children.length; i++) {
    const next = children[i];
    if (isComment(next)) continue;
    if (next.type === 'break') return false;
    if (next.type !== 'text') return true;
    if (next.value.split(/\r?\n/, 1)[0].trim()) return true;
    if (next.value.includes('\n')) return false;
  }
  return false;
}

// The writer changes a newline before HTML to a space. Separate the two
// only when the comment line continues the paragraph. Otherwise a backslash
// before the standalone comment would become visible to the learner.
function commentBreaks(paragraph: Paragraph): Paragraph {
  const { children } = paragraph;
  if (!children.some(isComment)) return paragraph;
  const result: PhrasingContent[] = [];
  children.forEach((node, index) => {
    const previous = result.at(-1);
    if (
      isComment(node) &&
      (previous?.type === 'break' ||
        (previous?.type === 'text' && previous.value.endsWith('\n')))
    ) {
      if (hasWordsAfter(children, index))
        result.push({ type: 'text', value: '' });
      else if (previous.type === 'break')
        result[result.length - 1] = { type: 'text', value: ' ' };
    }
    result.push(node);
  });
  return { ...paragraph, children: result };
}

function writeElements() {
  const extension = mdxJsxToMarkdown();
  const handlers = extension.handlers;
  if (!handlers) return extension;

  handlers.paragraph = (node: Paragraph, parent, state, info) =>
    defaultHandlers.paragraph(commentBreaks(node), parent, state, info);

  // Pictures, tables and media without children arrive as complete HTML tags.
  handlers.html = Object.assign((node: Html, parent: Parents | undefined) => {
    if (!node.value.startsWith('<!--')) return escapeLineBreaks(node.value);
    // An empty line ends the paragraph even inside a quote. Write the
    // pasted comment on its own lines within the same quote.
    if (parent?.type === 'paragraph' && /\n\s*\n/.test(node.value)) {
      const before = parent.children[0] === node ? '' : '\n\n';
      const after = parent.children.at(-1) === node ? '' : '\n\n';
      return before + node.value + after;
    }
    return node.value;
  }, defaultHandlers.html);

  for (const type of ['mdxJsxTextElement', 'mdxJsxFlowElement'] as const) {
    const write = handlers[type];
    if (!write) continue;
    const handle: typeof write = (node: Nodes, parent, state, info) => {
      if (node.type !== type) return write(node, parent, state, info);
      const attributes = node.attributes.map((attribute) =>
        attribute.type === 'mdxJsxAttribute' &&
        typeof attribute.value === 'string'
          ? { ...attribute, value: escapeWhitespace(attribute.value) }
          : attribute,
      );
      return write({ ...node, attributes }, parent, state, info);
    };
    // Keep the Markdown lookahead for adjacent elements.
    handlers[type] = Object.assign(handle, write);
  }
  return extension;
}

export const htmlPlugin = realmPlugin<{ editor?: boolean }>({
  init(realm, params) {
    // In playback the editor's original handler consumes comments without
    // adding children to activities, tabs or other blocks.
    const readOnly = realm.getValue(readOnly$);
    if (!readOnly) {
      realm.pubIn({
        [addMdastExtension$]: commentFromMarkdown,
        [addComposerChild$]: CommentPaste,
        [addNestedEditorChild$]: CommentPaste,
      });
    }
    realm.pubIn({
      [addActivePlugin$]: 'html',
      [addLexicalNode$]: params?.editor
        ? [EditorHTMLNode, editorHtmlReplacement, CommentNode]
        : [GenericHTMLNode, CommentNode],
      [syntaxExtensions$]: withCommentLines(
        realm.getValue(syntaxExtensions$),
        readOnly,
      ),
      // In the editor our visitors run before the built-in HTML fallback
      // so that generic elements keep their original block or inline type.
      [addImportVisitor$]: [
        importComment,
        MdastIFrameVisitor,
        params?.editor
          ? { ...MdastGenericHtmlVisitor, priority: -99 }
          : MdastGenericHtmlVisitor,
        createRawHtmlVisitor(realm),
      ],
      [addExportVisitor$]: [
        exportComment,
        exportCommentSpace,
        LexicalIFrameVisitor,
        params?.editor
          ? { ...LexicalGenericHtmlVisitor, priority: -99 }
          : LexicalGenericHtmlVisitor,
      ],
      // Serialize mdxJsxTextElement/FlowElement nodes (our generic spans) WITH
      // their attributes. RC5 does not register MDXEditor's jsxPlugin, so this
      // to-markdown extension is otherwise absent and the export drops all JSX
      // element attributes (e.g. `lang`), emitting only the inner text.
      [addToMarkdownExtension$]: writeElements(),
    });
  },
});
