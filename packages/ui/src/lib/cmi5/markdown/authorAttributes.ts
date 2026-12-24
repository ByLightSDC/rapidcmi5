import type { CSSProperties } from 'react';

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
  if (/^--[^\s-]\S*$/.test(name)) return true;
  if (!/^-?[a-z][a-z-]*$/i.test(name) || name === 'cssText') return false;
  const member: unknown = Reflect.get(
    document.createElement('span').style,
    name,
  );
  return member === undefined || typeof member === 'string';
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
      (text.match(rule) ?? []).flatMap((entry) => {
        const colon = entry.indexOf(':');
        const name = entry.slice(0, Math.max(colon, 0)).trim();
        const value = entry.slice(colon + 1).trim();
        return name && value ? [[reactName(name), value]] : [];
      }),
    ),
  );

/**
 * Whether an attribute of a tag or an image is passed on to its element. Event handler,
 * is and ref attributes are left out, and so are the other names that React keeps for
 * itself.
 */
export const isPlainAttribute = (name: string) =>
  !/^(?:on.*|is|ref|key|children|dangerouslySetInnerHTML)$/i.test(name);
