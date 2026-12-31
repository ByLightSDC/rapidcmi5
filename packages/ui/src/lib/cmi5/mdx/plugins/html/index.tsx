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
import { convertMarkdownToMdast } from '../../util/conversion';
import type { Extension } from 'micromark-util-types';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import type {
  Emphasis,
  Strong,
  Delete,
  Highlight,
  Heading,
  Html,
  Nodes,
  Paragraph,
  PhrasingContent,
  Parents,
} from 'mdast';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { highlightMarkToMarkdown } from 'mdast-util-highlight-mark';
import {
  defaultHandlers,
  type Handle,
  type State,
} from 'mdast-util-to-markdown';

import {
  CommentNode,
  CommentPaste,
  exportComment,
  exportCommentSpace,
  importComment,
} from './CommentNode';
import { commentFromMarkdown, withCommentLines } from './comment';
import { TableReadingColours } from './TableReadingColours';
import { EditorHTMLNode, editorHtmlReplacement } from './EditorHTMLNode';
import { LexicalIFrameVisitor } from './LexicalIFrameVisitor';
import { MdastIFrameVisitor } from './MdastIFrameVisitor';
import { LexicalGenericHtmlVisitor } from './LexicalGenericHtmlVisitor';
import { MdastGenericHtmlVisitor } from './MdastGenericHtmlVisitor';
import { inheritFormats, joinStrike } from './inlineFormats';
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

function writeElements(syntax: () => Extension[]) {
  const extension = mdxJsxToMarkdown();
  const handlers = extension.handlers;
  if (!handlers) return extension;

  const formats = {
    strong: ['strong', defaultHandlers.strong],
    emphasis: ['em', defaultHandlers.emphasis],
    delete: ['del', gfmStrikethroughToMarkdown().handlers?.delete],
    highlight: ['mark', highlightMarkToMarkdown.handlers?.highlight],
  } as const;

  const tags = new Map<string, string>(
    Object.entries(formats).map(([type, [tag]]) => [tag, type]),
  );

  // Equivalent nesting orders can give the same text the same marks.
  function formattedText(root: Nodes, definitions?: Set<string>) {
    const runs: string[][] = [];
    function visit(node: Nodes, marks: string[]) {
      // Only this block is parsed, so its references need local definitions.
      if (node.type === 'footnoteReference')
        definitions?.add(`[^${node.identifier}]: x`);
      if (node.type === 'linkReference' || node.type === 'imageReference')
        definitions?.add(`[${node.identifier}]: x`);
      if (node.type === 'text' || node.type === 'inlineCode') {
        if (node.value) runs.push([node.value, node.type, ...marks]);
      } else if ('children' in node) {
        // The editor exports underline as two raw tags around sibling nodes.
        const format =
          node.type === 'link'
            ? node.url
            : node.type === 'mdxJsxTextElement'
              ? tags.get(node.name ?? '')
              : node.type;
        const next =
          node === root || !format ? marks : [...marks, format].sort();
        for (const child of node.children) visit(child, next);
      }
    }
    visit(root, []);
    return JSON.stringify([root.type, runs]);
  }

  const useTags = new WeakSet<State>();
  for (const type of ['strong', 'emphasis', 'delete', 'highlight'] as const) {
    const [name, write] = formats[type];
    if (!write) continue;
    const original: Handle = write;
    const handle: Handle = (
      node: Strong | Emphasis | Delete | Highlight,
      parent,
      state,
      info,
    ) => {
      const { children } = node;
      if (
        children.every((child) => child.type === 'text' && child.value === '')
      )
        return '';
      const first = children[0];
      const last = children.at(-1);
      if (
        useTags.has(state) ||
        (first?.type === 'text' && /^\s/.test(first.value)) ||
        (last?.type === 'text' && /\s$/.test(last.value))
      ) {
        return state.handle(
          { type: 'mdxJsxTextElement', name, attributes: [], children },
          parent,
          state,
          info,
        );
      }
      return original(node, parent, state, info);
    };
    handlers[type] = Object.assign(handle, original);
  }

  // The writer rebuilds the tree on each keystroke. Keep one parse per
  // starting line so typing over the same text replaces the previous result.
  const checked = new Map<
    number,
    { source: string; syntax: Extension[]; actual: string }
  >();

  // A single delimiter can change the meaning of the adjoining runs.
  // Check the complete block with the same syntax used on reopening.
  const writeBlock: Handle = (
    node: Paragraph | Heading,
    parent,
    state,
    info,
  ) => {
    const block = node.type === 'paragraph' ? commentBreaks(node) : node;
    const write = () =>
      block.type === 'paragraph'
        ? defaultHandlers.paragraph(block, parent, state, info)
        : defaultHandlers.heading(block, parent, state, info);
    const markdown = write();
    const hasMarks = (child: Nodes): boolean =>
      child.type in formats ||
      ('children' in child && child.children.some(hasMarks));
    if (!hasMarks(block)) return markdown;
    try {
      const definitions = new Set<string>();
      const expected = formattedText(block, definitions);
      const source = [markdown, ...definitions].join('\n\n');
      const extensions = syntax();
      const line = info.now.line;
      let previous = checked.get(line);
      if (previous?.source !== source || previous.syntax !== extensions) {
        const { children } = convertMarkdownToMdast(
          source,
          extensions,
          definitions.size ? [gfmFootnoteFromMarkdown()] : [],
        );
        const actual =
          children.length === 1 + definitions.size
            ? formattedText(children[0])
            : '';
        previous = { source, syntax: extensions, actual };
        checked.set(line, previous);
      }
      if (previous.actual === expected) return markdown;
    } catch {
      // Unmatched delimiters around an inline element can also make the source unreadable.
    }
    useTags.add(state);
    try {
      return write();
    } finally {
      useTags.delete(state);
    }
  };

  handlers.paragraph = writeBlock;
  handlers.heading = writeBlock;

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
    } else if (!params?.editor) {
      realm.pubIn({
        [addComposerChild$]: TableReadingColours,
        [addNestedEditorChild$]: TableReadingColours,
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
        inheritFormats,
        importComment,
        MdastIFrameVisitor,
        params?.editor
          ? { ...MdastGenericHtmlVisitor, priority: -99 }
          : MdastGenericHtmlVisitor,
        createRawHtmlVisitor(realm),
      ],
      [addExportVisitor$]: [
        joinStrike,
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
      [addToMarkdownExtension$]: writeElements(() =>
        realm.getValue(syntaxExtensions$),
      ),
    });
  },
});
