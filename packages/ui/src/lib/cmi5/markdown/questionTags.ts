import type { Html, Root } from 'mdast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';
import { escapeHtml } from './KeyboardPlugin';

const documentTag =
  /^<(?:[!?]|\/?(?:html|head|body|title|meta|link|base)(?=[\s/>]))/i;
// Match whole tags so examples in quoted attributes stay inside those attributes.
const markup =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<(script|style)(?=[\s/>])[^>]*>[\s\S]*?<\/\1\s*>|<\/?[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
const codeTag = /^<\/?(?:script|style)(?=[\s/>])/i;
const single = /^(area|br|col|embed|hr|img|input|param|source|track|wbr)$/i;

/** Keep literal examples out of the HTML parser, which can swallow the rest of a question. */
export const questionTags: Plugin<[], Root> = () => (tree) => {
  visit(tree, (parent) => {
    if (!('children' in parent)) return;
    // Markdown can split a table or list across several HTML blocks.
    const block = [
      'root',
      'blockquote',
      'listItem',
      'footnoteDefinition',
      'containerDirective',
    ].includes(parent.type);
    const open = new Map<string, Html[]>();
    for (const node of parent.children) {
      if (node.type !== 'html') continue;
      if (block) {
        node.value = node.value.replace(markup, (tag, code) => {
          if (code) return '';
          return documentTag.test(tag) || codeTag.test(tag)
            ? escapeHtml(tag)
            : tag;
        });
        continue;
      }
      if (
        documentTag.test(node.value) ||
        /^<(?:img|input|source|track)\s*\/?>$/i.test(node.value)
      ) {
        node.value = escapeHtml(node.value);
        continue;
      }
      const tag = /^<(\/?)([a-z][\w-]*)(?=[\s/>])/i.exec(node.value);
      if (!tag) continue;
      const name = tag[2].toLowerCase();
      if (
        !tag[1] &&
        (single.test(name) ||
          (/^(svg|math)$/.test(name) && node.value.endsWith('/>')))
      )
        continue;
      // The final HTML filter drops paired scripts and styles with their contents.
      const key = codeTag.test(node.value)
        ? name
        : node.position?.start.line + ':' + name;
      const starts = open.get(key) ?? [];
      if (!tag[1]) {
        starts.push(node);
        open.set(key, starts);
      } else if (!starts.pop()) {
        node.value = escapeHtml(node.value);
      }
    }
    for (const starts of open.values()) {
      for (const node of starts) node.value = escapeHtml(node.value);
    }
  });
};
