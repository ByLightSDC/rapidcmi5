import type { CSSProperties } from 'react';
import type { Image, Parent, PhrasingContent, Root } from 'mdast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';
import { isPlainAttribute, readStyle } from './authorAttributes';

/** Reads the escapes and the character references in a source as Markdown does. */
const decode = (source: string) => {
  const area = document.createElement('textarea');
  return source.replace(
    /\\([!-/:-@[-`{-~])|&(?:#\d{1,7}|#x[\da-f]{1,6}|[\da-z]{1,31});/gi,
    (reference, escaped?: string) => {
      if (escaped) return escaped;
      area.innerHTML = reference;
      return area.value;
    },
  );
};

/** What one reading of a list takes as a quoted value and as a word without a meaning. */
const tokenWith = (double: string, single: string, other: string) =>
  new RegExp(
    `([^\\s="'{}]+)([ \\t]*=[ \\t]*)(?:${double}|${single}|([^\\s="'{}]+))` +
      `|[^\\s="'{}]+|${other}|(\\r\\n|\\r|\\n)|[ \\t]+`,
    'y',
  );

const escapedText = '(?:\\\\.|[^"\\\\\\r\\n])*';
const text = '[^"\\r\\n]*';
const inBraces = '{[^"{}\\r\\n]*}';
// Any other text behind a value shows that its quote is not the one that ends it.
const valueEnd = `(?=[\\s}]|[^\\s="'{}]+[ \\t]*=)`;

// The readings of a list, of which the first one that finds an end counts.
const tokens = [
  // A backslash keeps the quote behind it in the value.
  tokenWith(
    `"(${escapedText})"${valueEnd}`,
    "'((?:\\\\.|[^'\\\\\\r\\n])*)'",
    `"${escapedText}"${valueEnd}|${inBraces}|[=']`,
  ),
  // The backslash is a plain letter, as in title="C:\".
  tokenWith(`"(${text})"`, `'([^'\\r\\n]*)'`, `"${text}"|${inBraces}|[=']`),
  // A quote or a brace has no counterpart, as in title="Lake}.
  tokenWith(
    `"([^"}\\r\\n]*)(?:"|(?=}))`,
    `'([^'}\\r\\n]*)(?:'|(?=}))`,
    `"${text}"|[='"{]`,
  ),
];

type Attribute = [name: string, text: string];

const readWith = (token: RegExp, source: string, start: number) => {
  if (!source.startsWith('{:', start)) return undefined;
  const attributes: Attribute[] = [];
  let hasLines = false;
  let hasOnlyQuoted = true;
  token.lastIndex = start + 2;
  for (;;) {
    const end = token.lastIndex;
    if (source[end] === '}') {
      // A text of several lines in braces is a list only when nothing else is in it.
      return hasLines && !hasOnlyQuoted
        ? undefined
        : { attributes, end: end + 1 };
    }
    const found = token.exec(source);
    if (!found) return undefined;
    const [all, name, equals, double, single, plain, line] = found;
    if (line) hasLines = true;
    const quoted = double ?? single;
    if (all.trim() && (quoted === undefined || equals !== '=')) {
      hasOnlyQuoted = false;
    }
    if (name) attributes.push([name, quoted ?? plain]);
  }
};

const readOneList = (source: string, start: number) => {
  for (const token of tokens) {
    const list = readWith(token, source, start);
    if (list) return list;
  }
  return undefined;
};

/**
 * Finds and reads the attribute lists at a place in a source. On one line a list ends at
 * the first closing brace outside of a quoted value, and words that are no attribute are
 * skipped. Over several lines it holds only attributes such as name="value".
 * @returns The attributes and the end of the lists, or undefined when none is there
 */
const readLists = (source: string, start: number) => {
  let lists: { attributes: Attribute[]; end: number } | undefined;
  let from = start;
  for (;;) {
    const next = readOneList(source, from);
    if (!next) return lists;
    lists = {
      attributes: [...(lists?.attributes ?? []), ...next.attributes],
      end: next.end,
    };
    // One list can follow another.
    from = next.end;
    while (/[ \t]/.test(source.charAt(from))) from += 1;
  }
};

const textOf = (node: PhrasingContent): string => {
  if ('value' in node) return node.value;
  return 'children' in node ? node.children.map(textOf).join('') : '';
};

/**
 * Takes the source up to an offset, which is the end of an attribute list, off the nodes
 * behind an image. Other plugins may have made links and tags of the list, and a node that
 * they made can be without a position.
 * @returns The nodes behind the list, or undefined when its end is not found in them
 */
const withoutList = (
  nodes: PhrasingContent[],
  source: string,
  start: number,
  end: number,
): PhrasingContent[] | undefined => {
  // Markdown takes the spaces around a line break out of a text.
  const listFrom = (offset: number) =>
    decode(source.slice(offset, end).replace(/[ \t]*(\r?\n)[ \t]*/g, '$1'));

  let list = listFrom(start);
  for (const [index, node] of nodes.entries()) {
    const rest = nodes.slice(index + 1);
    const nodeStart = node.position?.start.offset;
    const nodeEnd = node.position?.end.offset;
    if (nodeStart === undefined || nodeEnd === undefined) {
      const text = textOf(node);
      if (text.length < list.length && list.startsWith(text)) {
        list = list.slice(text.length);
        continue;
      }
      if (!text.startsWith(list)) return undefined;
      const value = text.slice(list.length);
      return value ? [{ type: 'text', value }, ...rest] : rest;
    }
    list = listFrom(nodeEnd);
    if (nodeEnd < end) continue;
    if (nodeEnd === end) return rest;
    if (node.type === 'text') {
      const taken = listFrom(nodeStart);
      if (!node.value.startsWith(taken)) return undefined;
      return [{ type: 'text', value: node.value.slice(taken.length) }, ...rest];
    }
    // An emphasis or a link that starts in the list keeps what it has behind the list. An
    // address or a tag that does so has read the end of the list as a part of itself.
    const isAddress = node.type === 'link' && source[nodeStart] !== '[';
    if ('children' in node && !isAddress && node.type !== 'textDirective') {
      const first = node.children[0]?.position?.start.offset ?? nodeStart;
      const children = withoutList(node.children, source, first, end);
      return children && [{ ...node, children } as PhrasingContent, ...rest];
    }
    return [{ type: 'text', value: source.slice(end, nodeEnd) }, ...rest];
  }
  return undefined;
};

/**
 * Gives an image the attribute lists that directly follow it. They are read from the
 * source, because a colon or an address in them has become a tag or a link. A list whose
 * end is not found stays in the text.
 */
export const imagePlugin: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file);

  visit(tree, 'image', (node: Image, index, parent: Parent | undefined) => {
    const start = node.position?.end.offset;
    if (!parent || index === undefined || start === undefined) return;
    const end = readLists(source, start)?.end;
    if (end === undefined) return;
    const behind = withoutList(
      parent.children.slice(index + 1) as PhrasingContent[],
      source,
      start,
      end,
    );
    if (!behind) return;

    node.data = {
      ...node.data,
      hProperties: {
        ...node.data?.hProperties,
        moreAttributes: source.slice(start, end),
      },
    };
    parent.children = [...parent.children.slice(0, index + 1), ...behind];
  });
};

/**
 * Takes the style out of the attributes of a node that has one and puts it back as
 * the object that React expects
 * @param nodeProperties
 * @returns
 */
export const getCleanAttributes = (nodeProperties: any) => {
  if (nodeProperties.style && typeof nodeProperties.style === 'string') {
    return { ...nodeProperties, style: readStyle(nodeProperties.style) };
  }
  return undefined;
};

/**
 * Supports syntax to defining attributes on an Img Tag
 * Inspired by https://python-markdown.github.io/extensions/attr_list/
 * Working Example ![](https://picsum.photos/200){: style="height:300px;"}
 * @param attributesStr
 * @returns
 */
export const parseAttributeList = (
  attributesStr: string,
): Record<string, string | CSSProperties> =>
  Object.fromEntries(
    (readLists(attributesStr, 0)?.attributes ?? [])
      .filter(([name]) => isPlainAttribute(name))
      // The first attribute of a name counts, and here the last entry does.
      .reverse()
      .map(([name, text]) => {
        const value = decode(text);
        return [name, name === 'style' ? readStyle(value) : value];
      }),
  );
