import type { Root } from 'hast';
import type { CSSProperties } from 'react';
import { defaultUrlTransform } from 'react-markdown';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';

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
 * srcdoc, is and ref attributes are left out, and so are the other names that React keeps
 * for itself, those that replace the content of an element and those that choose another
 * element for a component of the parser.
 */
export const isPlainAttribute = (name: string) =>
  !/^(?:on.*|srcdoc|is|ref|key|children|innerHTML|outerHTML|dangerouslySetInnerHTML|as|component|LinkComponent|PreTag|CodeTag)$/i.test(
    name,
  );

// The Markdown component only checks the addresses of the tags that have them in HTML.
const linkAddress = /^(?:(?:xlink:?)?href|to)$/i;

// An animation writes its attributes on its targets. It has no address of its own.
const targetAddress =
  /^(?:(?:xlink:?)?href|src|data|action|formaction|to|protocol)$/i;

// The browser knows the elements of a drawing by their names without a prefix, while the
// parser only knows an animation without one.
const leftOut = /(?:^|:)script$|:animate$/i;

/**
 * A rehype plugin that leaves script elements out of a question, keeps the plain attributes
 * of the other elements, and gives them a style that React can set. The style becomes an
 * object here, for the elements with a component of the parser as well as for the others.
 * It must be the last plugin, because the others read a style as text.
 */
export const authorAttributesPlugin: Plugin<[], Root> = () => (tree) => {
  visit(tree, 'element', ({ tagName, properties }, index, parent) => {
    if (parent && index !== undefined && leftOut.test(tagName)) {
      parent.children.splice(index, 1);
      return [SKIP, index];
    }
    for (const [name, value] of Object.entries(properties)) {
      if (
        !isPlainAttribute(name) ||
        (tagName === 'animate' && targetAddress.test(name)) ||
        // The button of the parser takes an action of its own, which is no text.
        (tagName === 'button' && name === 'action') ||
        (typeof value === 'string' &&
          linkAddress.test(name) &&
          defaultUrlTransform(value) !== value)
      ) {
        delete properties[name];
      }
    }
    const { style } = properties;
    if (typeof style === 'string') {
      // Authors also write the sign of a colour as in Markdown, with a backslash.
      Object.assign(properties, {
        style: readStyle(style.replace(/\\#/g, '#')),
      });
    }
    return undefined;
  });
};
