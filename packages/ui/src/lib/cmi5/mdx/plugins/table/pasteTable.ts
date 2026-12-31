import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import type { PhrasingContent, Table, Text } from 'mdast';
import type { MdxJsxTextElement } from 'mdast-util-mdx';
import { tableGrid } from './tableGrid';
import { extractCaption, extractRows, joinLines } from './methods';

const inline = /^(a|strong|em|del|u|code|sub|sup|mark|span|br|kbd|small)$/;
const structure = /^(table|caption|thead|tbody|tfoot|tr|td|th)$/;
const aliases: Record<string, string> = {
  b: 'strong',
  i: 'em',
  s: 'del',
  strike: 'del',
};
const block = /^(p|div|li|h[1-6]|blockquote|pre)$/;

function attributes(element: Element) {
  const values: Record<string, string> = {};
  const name = element.localName;
  if (name === 'th' || name === 'td') {
    for (const key of ['scope', 'rowspan', 'colspan']) {
      const value = element.getAttribute(key);
      if (value) values[key] = value;
    }
  }
  if (name === 'a') {
    const href = element.getAttribute('href');
    if (href && isSlideAddress(href)) values['href'] = href;
    const title = element.getAttribute('title');
    if (title) values['title'] = joinLines(title);
  }
  if (name === 'span' && element.getAttribute('lang'))
    values['lang'] = element.getAttribute('lang') ?? '';
  if (element instanceof HTMLElement && /^(td|th|span)$/.test(name)) {
    const kept = document.createElement('span').style;
    for (const key of [
      'color',
      'background-color',
      'text-align',
      'vertical-align',
      'font-weight',
      'font-style',
      'text-decoration-line',
      'width',
      'height',
    ]) {
      const value = element.style.getPropertyValue(key);
      if ((value && !value.includes('(')) || /^rgba?\([\d.,% ]+\)$/.test(value))
        kept.setProperty(key, value);
    }
    if (kept.cssText) values['style'] = kept.cssText;
  }
  return Object.entries(values).map(([name, value]) => ({
    type: 'mdxJsxAttribute' as const,
    name,
    value,
  }));
}

/** Import the table as a tree so that inner rows belong only to their own table. */
export function pasteTable(element: HTMLElement): Table {
  let flattened = false;
  // Inline wrappers share one line, including spans that contain only a space.
  function read(
    parent: Element,
    pre = false,
    line: { last?: Text } = {},
  ): PhrasingContent[] {
    function endLine() {
      if (line.last?.value.endsWith(' '))
        line.last.value = line.last.value.slice(0, -1);
      delete line.last;
    }
    const content: PhrasingContent[] = [];
    let separate = false;
    for (const child of Array.from(parent.childNodes)) {
      const image = child instanceof Element && child.localName === 'img';
      if (image || child.nodeType === Node.TEXT_NODE) {
        if (image) flattened = true;
        const text =
          (image ? child.getAttribute('alt') : child.textContent) ?? '';
        if (pre) {
          text.split(/\r\n?|\n/).forEach((value, index) => {
            if (index) content.push({ type: 'break' });
            if (value) content.push({ type: 'text', value });
          });
          continue;
        }
        let value = text.replace(/[ \t\r\n\f]+/g, ' ');
        if (
          value.startsWith(' ') &&
          (!line.last || line.last.value.endsWith(' '))
        )
          value = value.slice(1);
        if (!value) continue;
        if (separate) content.push({ type: 'break' });
        separate = false;
        line.last = { type: 'text', value };
        content.push(line.last);
        continue;
      }
      if (!(child instanceof Element)) continue;
      const tag = child.localName;
      if (/^(style|script|template|colgroup|col|meta|link)$/.test(tag))
        continue;
      const name = Object.prototype.hasOwnProperty.call(aliases, tag)
        ? aliases[tag]
        : tag;
      const ownLine = structure.test(name) || block.test(name) || name === 'br';
      if (ownLine) endLine();
      const children = read(child, pre || name === 'pre', ownLine ? {} : line);
      const attrs = attributes(child);
      if (content.length && (separate || block.test(name)))
        content.push({ type: 'break' });
      separate = block.test(name);
      if (
        structure.test(name) ||
        (inline.test(name) &&
          (name !== 'a' || attrs.some((a) => a.name === 'href')))
      ) {
        if (name === 'span' && !attrs.length) content.push(...children);
        else
          content.push({
            type: 'mdxJsxTextElement',
            name,
            attributes: attrs,
            children,
          });
      } else {
        if (!/^(p|div|font|o:p)$/.test(name)) flattened = true;
        content.push(...children);
      }
    }
    if (block.test(parent.localName) || structure.test(parent.localName))
      endLine();
    return content;
  }
  const table: MdxJsxTextElement = {
    type: 'mdxJsxTextElement',
    name: 'table',
    attributes: [],
    children: read(element),
  };
  const caption = extractCaption(table.children);
  const rows = extractRows(table);
  const { positions, overlap } = tableGrid(rows);
  // Two cells cannot share a position. Keep the starts of the cells and
  // fill only the gaps between them, without expanding a large empty area.
  if (overlap) {
    flattened = true;
    rows.forEach((row, y) => {
      let next = 0;
      row.children = positions[y].flatMap(({ cell, column }) => {
        const blanks = [];
        while (next < column) {
          const span = Math.min(1000, column - next);
          blanks.push({
            type: 'tableCell' as const,
            children: [],
            data: span > 1 ? { colSpan: span } : undefined,
          });
          next += span;
        }
        next++;
        const data = { ...cell.data };
        delete data.rowSpan;
        delete data.colSpan;
        return [...blanks, { ...cell, data }];
      });
    });
  }
  return { type: 'table', children: rows, data: { caption, flattened } };
}
