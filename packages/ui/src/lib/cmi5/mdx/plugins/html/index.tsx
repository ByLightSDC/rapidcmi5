import {
  realmPlugin,
  addActivePlugin$,
  addExportVisitor$,
  addLexicalNode$,
  GenericHTMLNode,
  addImportVisitor$,
  addToMarkdownExtension$,
} from '@mdxeditor/editor';
import { mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import type { Html, Nodes } from 'mdast';
import { defaultHandlers } from 'mdast-util-to-markdown';

import { LexicalIFrameVisitor } from './LexicalIFrameVisitor';
import { MdastIFrameVisitor } from './MdastIFrameVisitor';
import { LexicalGenericHtmlVisitor } from './LexicalGenericHtmlVisitor';
import { MdastGenericHtmlVisitor } from './MdastGenericHtmlVisitor';
import { createRawHtmlVisitor } from './MdastRawHtmlVisitor';
import { escapeLineBreaks, escapeWhitespace } from './attributeWhitespace';

function writeElements() {
  const extension = mdxJsxToMarkdown();
  const handlers = extension.handlers;
  if (!handlers) return extension;

  // Pictures, tables and media without children arrive as complete HTML tags.
  handlers.html = Object.assign(
    (node: Html) => escapeLineBreaks(node.value),
    defaultHandlers.html,
  );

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

export const htmlPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addActivePlugin$]: 'html',
      [addLexicalNode$]: [GenericHTMLNode],
      // iframe visitors keep their higher priority so they win for <iframe>;
      // the generic visitors (priority -100) handle every other raw HTML
      // element — notably `<span lang="…">` for the Language of Parts feature —
      // so it round-trips instead of throwing on export.
      [addImportVisitor$]: [
        MdastIFrameVisitor,
        MdastGenericHtmlVisitor,
        createRawHtmlVisitor(realm),
      ],
      [addExportVisitor$]: [LexicalIFrameVisitor, LexicalGenericHtmlVisitor],
      // Serialize mdxJsxTextElement/FlowElement nodes (our generic spans) WITH
      // their attributes. RC5 does not register MDXEditor's jsxPlugin, so this
      // to-markdown extension is otherwise absent and the export drops all JSX
      // element attributes (e.g. `lang`), emitting only the inner text.
      [addToMarkdownExtension$]: writeElements(),
    });
  },
});
