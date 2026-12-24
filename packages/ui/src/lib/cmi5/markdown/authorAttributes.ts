import type { CSSProperties } from 'react';

// A quoted text, a bracket or an escape may hold a semicolon that ends no rule.
const rule =
  /(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:"[^"]*"|'[^']*'|\([^()]*\)|[^()"'])*\)|\\.|[^;])+/gs;

/**
 * Reads the text of a style attribute as the object that React expects. A rule is left
 * out when it has no value, when its name cannot be the name of a CSS property, or when
 * the name is another member of the style of an element, such as length. React would stop
 * the page on some of those. The rest of the style stays.
 */
export const readStyle = (text: string): CSSProperties => {
  const known: object = document.createElement('span').style;
  const rules = (text.match(rule) ?? []).flatMap((entry) => {
    const colon = entry.indexOf(':');
    const name = entry.slice(0, Math.max(colon, 0)).trim();
    const value = entry.slice(colon + 1).trim();
    if (!value) return [];
    // The case of a custom property counts, and React sets it under its own name.
    if (/^--[^\s-]\S*$/.test(name)) return [[name, value]];
    if (!/^-?[a-z][a-z-]*$/i.test(name)) return [];
    // A name such as backgroundColor is already spelled as React expects it.
    const isReactName =
      !name.includes('-') && typeof Reflect.get(known, name) === 'string';
    const key = isReactName
      ? name
      : name
          .toLowerCase()
          .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    // The style of an element also has members that are no CSS property. Except for
    // the text of the whole style, none of them is a text.
    const member: unknown = Reflect.get(known, key);
    const isProperty =
      key !== 'cssText' && (member === undefined || typeof member === 'string');
    return isProperty ? [[key, value]] : [];
  });
  return Object.fromEntries(rules);
};

/**
 * Whether an attribute of a tag or an image is passed on to its element. Event handler,
 * is and ref attributes are left out, and so are the other names that React keeps for
 * itself.
 */
export const isPlainAttribute = (name: string) =>
  !/^(?:on.*|is|ref|key|children|dangerouslySetInnerHTML)$/i.test(name);
