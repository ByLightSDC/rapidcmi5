import type { CSSProperties } from 'react';
import type { Image, Parent, PhrasingContent, Root } from 'mdast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';
import { isPlainAttribute, readStyle } from './authorAttributes';

// A list holds name="value", name=value, .class and #id. Any other text in the braces is
// no list, so an open list does not end at a brace of the text behind it.
const attributeList =
  /^\{:(?:\s*(?:[^\s"'={}]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'={}]+(?=[\s}]))|[.#][^\s"'={}]+(?=[\s}])))+\s*\}/;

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

const textOf = (node: PhrasingContent): string => {
  if ('value' in node) return node.value;
  return 'children' in node ? node.children.map(textOf).join('') : '';
};

/**
 * Takes the source from start to end, which is an attribute list, off the nodes behind an
 * image. Other plugins may have made links and tags of it, and a node that they made can
 * be without a position.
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
    const nodeEnd = node.position?.end.offset;
    let behind: string;
    if (nodeEnd !== undefined && nodeEnd <= end) {
      list = listFrom(nodeEnd);
      if (nodeEnd < end) continue;
      behind = '';
    } else if (nodeEnd !== undefined && node.type !== 'text') {
      behind = decode(source.slice(end, nodeEnd));
    } else {
      const text = textOf(node);
      if (text.length < list.length && list.startsWith(text)) {
        list = list.slice(text.length);
        continue;
      }
      if (!text.startsWith(list)) return undefined;
      behind = text.slice(list.length);
    }
    const rest = nodes.slice(index + 1);
    return behind ? [{ type: 'text', value: behind }, ...rest] : rest;
  }
  return undefined;
};

/**
 * Gives an image the list of attributes that directly follows it. The list is read
 * from the source, because a colon or an address in it has become a tag or a link. A list
 * without an end in the same paragraph stays in the text.
 */
export const imagePlugin: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file);

  visit(tree, 'image', (node: Image, index, parent: Parent | undefined) => {
    const start = node.position?.end.offset;
    if (!parent || index === undefined || start === undefined) return;
    const list = attributeList.exec(source.slice(start))?.[0];
    if (!list) return;
    const behind = withoutList(
      parent.children.slice(index + 1) as PhrasingContent[],
      source,
      start,
      start + list.length,
    );
    if (!behind) return;

    node.data = {
      ...node.data,
      hProperties: { ...node.data?.hProperties, moreAttributes: list },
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
export const parseAttributeList = (attributesStr: string) => {
  const attributes: Record<string, string | CSSProperties> = {};
  for (const [, name, double, single] of attributesStr.matchAll(
    /([^\s="'{}]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
  )) {
    if (name in attributes || !isPlainAttribute(name)) continue;
    const value = decode(double ?? single);
    attributes[name] = name === 'style' ? readStyle(value) : value;
  }
  return attributes;
};
