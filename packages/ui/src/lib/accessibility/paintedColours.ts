/*
 * Reads the colours a browser would paint, for the contrast checks in Jest.
 * JSDOM applies style rules in order, ignores how specific they are and has no
 * hovered state, so the winning rule is found here.
 */

export type Colour = [red: number, green: number, blue: number, alpha: number];

const hovered = 'data-hovered';

/** Reads a colour. It throws on a value it does not know, so a check cannot pass by accident. */
export function parseColour(value: string): Colour {
  if (value === 'transparent') return [0, 0, 0, 0];
  const short = /^#([0-9a-f]{3})$/i.exec(value)?.[1];
  const hex = short
    ? Array.from(short, (digit) => digit + digit).join('')
    : /^#([0-9a-f]{6}(?:[0-9a-f]{2})?)$/i.exec(value)?.[1];
  if (hex) {
    const channel = (index: number) =>
      Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    return [
      channel(0),
      channel(1),
      channel(2),
      hex.length === 8 ? channel(3) / 255 : 1,
    ];
  }
  const parts = /^rgba?\(([^)]+)\)$/.exec(value)?.[1].split(',').map(Number);
  if (parts && parts.length >= 3 && parts.every(Number.isFinite)) {
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  throw new Error(`Not a colour: "${value}"`);
}

/** Paints one colour over another. */
export function blendColours(front: Colour, back: Colour): Colour {
  const mix = (index: 0 | 1 | 2) =>
    front[index] * front[3] + back[index] * (1 - front[3]);
  return [mix(0), mix(1), mix(2), 1];
}

function luminance([red, green, blue]: Colour) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function colourContrast(a: Colour, b: Colour) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** Puts the pointer on an element, which also hovers everything around it. */
export function hoverOver(element: Element) {
  document
    .querySelectorAll(`[${hovered}]`)
    .forEach((earlier) => earlier.removeAttribute(hovered));
  for (
    let current: Element | null = element;
    current;
    current = current.parentElement
  ) {
    current.setAttribute(hovered, '');
  }
}

const isStyleRule = (rule: CSSRule): rule is CSSStyleRule =>
  'selectorText' in rule;
const isMediaRule = (rule: CSSRule): rule is CSSMediaRule => 'media' in rule;

/** The style rules that apply on a device with a pointer. */
function styleRules(rules: CSSRuleList): CSSStyleRule[] {
  return Array.from(rules).flatMap((rule) => {
    if (isStyleRule(rule)) return [rule];
    return isMediaRule(rule) && /^\(hover:\s*hover\)$/.test(rule.media.mediaText)
      ? styleRules(rule.cssRules)
      : [];
  });
}

/** Counts the ids, the classes with their like, and the element names of a selector. */
function specificity(selector: string) {
  const flat = selector.replace(/:not\(([^)]*)\)/g, '$1');
  const count = (pattern: RegExp) => flat.match(pattern)?.length ?? 0;
  return (
    count(/#/g) * 10_000 +
    count(/[.[:]/g) * 100 +
    count(/(^|[\s>+~])[a-z]/gi)
  );
}

/** The value of the first of the properties that the strongest rule sets. */
function declared(element: Element, properties: string[]) {
  let winner = { value: '', strength: -1 };
  const offer = (style: CSSStyleDeclaration, strength: number) => {
    const property = properties.find((name) => style.getPropertyValue(name));
    if (!property) return;
    const important =
      style.getPropertyPriority(property) === 'important' ? 1e9 : 0;
    if (strength + important >= winner.strength) {
      winner = {
        value: style.getPropertyValue(property).trim(),
        strength: strength + important,
      };
    }
  };
  Array.from(document.styleSheets)
    .flatMap((sheet) => styleRules(sheet.cssRules))
    .forEach((rule) =>
      rule.selectorText
        .split(/,(?![^(]*\))/)
        .map((selector) => selector.trim())
        // A pseudo element paints its own box and not the element.
        .filter((selector) => !/::|:(before|after)\b/.test(selector))
        .map((selector) => selector.replace(/:hover\b/g, `[${hovered}]`))
        .filter((selector) => element.matches(selector))
        .forEach((selector) => offer(rule.style, specificity(selector))),
    );
  if (element instanceof HTMLElement || element instanceof SVGElement) {
    offer(element.style, 1e8);
  }
  return winner.value;
}

/** Puts the value of a custom property, which children inherit, in place of its name. */
function resolveVariable(element: Element, value: string): string {
  const [, name, fallback] =
    /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(value) ?? [];
  if (!name) return value;
  for (
    let current: Element | null = element;
    current;
    current = current.parentElement
  ) {
    const found = declared(current, [name]);
    if (found) return resolveVariable(current, found);
  }
  return fallback ? resolveVariable(element, fallback) : '';
}

/** The text colour of an element, taken from around it when it has none of its own. */
export function textColour(element: Element): Colour {
  // A disabled MUI input paints its value in the text fill colour.
  const value = resolveVariable(
    element,
    declared(element, ['-webkit-text-fill-color']) ||
      declared(element, ['color']),
  );
  if (value && !/^(inherit|currentcolor)$/i.test(value)) {
    return parseColour(value);
  }
  if (!element.parentElement) throw new Error('The text has no colour.');
  return textColour(element.parentElement);
}

/** The colour behind an element: every background from the page to the element, one over the other. */
export function surfaceBehind(element: Element | null, page: string): Colour {
  if (!element) return parseColour(page);
  const value = resolveVariable(
    element,
    declared(element, ['background-color', 'background']),
  );
  const behind = surfaceBehind(element.parentElement, page);
  return value && !/^(none|inherit|initial)$/.test(value)
    ? blendColours(parseColour(value), behind)
    : behind;
}

/** Contrast of the text, or of an icon, against what is painted behind it. */
export function textContrast(element: Element, page: string) {
  const surface = surfaceBehind(element, page);
  return colourContrast(blendColours(textColour(element), surface), surface);
}

/** Contrast of the border, or of the focus outline, against the surface the element sits on. */
export function outlineContrast(
  element: Element,
  page: string,
  line: 'border' | 'outline' = 'border',
) {
  const surface = surfaceBehind(element.parentElement, page);
  const value = resolveVariable(
    element,
    declared(element, [`${line}-color`, line]),
  );
  const colour = /#[0-9a-f]+$|rgba?\([^)]*\)$/i.exec(value)?.[0] ?? value;
  return colourContrast(blendColours(parseColour(colour), surface), surface);
}
