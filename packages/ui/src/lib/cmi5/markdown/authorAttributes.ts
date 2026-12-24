import type { Root } from 'hast';
import type { CSSProperties } from 'react';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';

// A comment is no part of a rule, unless its marks are in a quoted text or an address.
const quotedOrComment =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\))|\/\*.*?\*\//gis;

// A quoted text, a bracket or an escape may hold a semicolon that ends no rule.
const rule =
  /(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:"[^"]*"|'[^']*'|\([^()]*\)|[^()"'])*\)|\\.|[^;])+/gs;

/**
 * Whether React can set a name on the style of an element. That style also has members
 * that are no CSS property, such as length, and React stops the page on some of them.
 * Except for cssText, which is the whole style, none of those is a text.
 */
const isStyleName = (name: string) => {
  // The name of a custom property never meets a member.
  if (/^--\S+$/.test(name)) return true;
  if (!/^-?[a-z][a-z-]*$/i.test(name) || name === 'cssText') return false;
  const known: object = document.createElement('span').style;
  return !(name in known) || typeof Reflect.get(known, name) === 'string';
};

/** The rules of a style whose names React can set. */
export const plainStyle = (style: object): CSSProperties =>
  Object.fromEntries(
    Object.entries(style).filter(([name]) => isStyleName(name)),
  );

/** The name of a CSS property as React expects it. */
const reactName = (name: string) => {
  if (name.startsWith('--')) return name;
  // A name such as backgroundColor already is.
  const known: object = document.createElement('span').style;
  if (!name.includes('-') && typeof Reflect.get(known, name) === 'string') {
    return name;
  }
  return name
    .toLowerCase()
    .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
};

/**
 * Reads the text of a style attribute as the object that React expects. A rule without a
 * value or with a name that React cannot set is left out, and the rest stays.
 */
export const readStyle = (text: string): CSSProperties =>
  plainStyle(
    Object.fromEntries(
      (text.replace(quotedOrComment, '$1').match(rule) ?? []).flatMap(
        (entry) => {
          const colon = entry.indexOf(':');
          const name = entry.slice(0, Math.max(colon, 0)).trim();
          const value = entry.slice(colon + 1).trim();
          return name && value ? [[reactName(name), value]] : [];
        },
      ),
    ),
  );

/**
 * Whether an attribute of a tag or an image is passed on to its element. Event handler,
 * is and ref attributes are left out, and so are the other names that React keeps for
 * itself.
 */
export const isPlainAttribute = (name: string) =>
  !/^(?:on.*|is|ref|key|children|dangerouslySetInnerHTML)$/i.test(name);

/**
 * A rehype plugin that gives each element of a question a style that React can set. The
 * style becomes an object here, for the elements with a component of the parser as well as
 * for the others. It must be the last plugin, because the others read a style as text.
 */
export const authorAttributesPlugin: Plugin<[], Root> = () => (tree) => {
  visit(tree, 'element', ({ properties }) => {
    const { style } = properties;
    if (typeof style === 'string') {
      // Authors also write the sign of a colour as in Markdown, with a backslash.
      Object.assign(properties, {
        style: readStyle(style.replace(/\\#/g, '#')),
      });
    }
  });
};
