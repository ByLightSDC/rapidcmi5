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
    return isMediaRule(rule) &&
      /^\(hover:\s*hover\)$/.test(rule.media.mediaText)
      ? styleRules(rule.cssRules)
      : [];
  });
}

/** Counts the ids, the classes with their like, and the element names of a selector. */
function specificity(selector: string) {
  const flat = selector.replace(/:not\(([^)]*)\)/g, '$1');
  const count = (pattern: RegExp) => flat.match(pattern)?.length ?? 0;
  return (
    count(/#/g) * 10_000 + count(/[.[:]/g) * 100 + count(/(^|[\s>+~])[a-z]/gi)
  );
}

type Selector = {
  selector: string;
  strength: number;
  /** The class of a selector that starts with one and names no other element. */
  ownClass?: string;
  style: CSSStyleDeclaration;
};

let known: { size: number; selectors: Selector[] } = {
  size: -1,
  selectors: [],
};

/** Every selector on the page. Styles are only ever added, so their number shows a change. */
function selectors(): Selector[] {
  const sheets = Array.from(document.styleSheets);
  const size = sheets.reduce((sum, sheet) => sum + sheet.cssRules.length, 0);
  if (size === known.size) return known.selectors;
  const found = sheets
    .flatMap((sheet) => styleRules(sheet.cssRules))
    .flatMap(({ selectorText, style }) =>
      selectorText
        .split(/,(?![^(]*\))/)
        .map((selector) => selector.trim())
        // A pseudo element paints its own box and not the element.
        .filter((selector) => !/::|:(before|after)\b/.test(selector))
        .map((selector) => ({
          selector: selector.replace(/:hover\b/g, `[${hovered}]`),
          strength: specificity(selector),
          ownClass: /^\.([\w-]+)[^\s>+~]*$/.exec(selector)?.[1],
          style,
        })),
    );
  known = { size, selectors: found };
  return found;
}

/** The one of the properties that a rule sets last, so a shorthand also resets what comes before it. */
function lastSet(style: CSSStyleDeclaration, properties: string[]) {
  const order = Array.from(style);
  return properties
    .filter((name) => style.getPropertyValue(name))
    .sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
}

/** The value that the strongest rule gives to any of the properties. */
function declared(element: Element, properties: string[]) {
  let winner = { value: '', strength: -1 };
  const offer = (style: CSSStyleDeclaration, strength: number) => {
    const property = lastSet(style, properties);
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
  selectors().forEach(({ selector, strength, ownClass, style }) => {
    if (ownClass && !element.classList.contains(ownClass)) return;
    if (element.matches(selector)) offer(style, strength);
  });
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

/** The colours of a gradient. It throws on any other image, whose colours nothing here can tell. */
function gradientStops(image: string): Colour[] {
  const parts =
    /^(?:repeating-)?(?:linear|radial|conic)-gradient\((.+)\)$/
      .exec(image)?.[1]
      .split(/,(?![^(]*\))/)
      .map((part) => part.trim()) ?? [];
  const isDirection = /^(to |from |at |circle|ellipse|-?[\d.]+(deg|turn|rad))/;
  const stops = isDirection.test(parts[0] ?? '') ? parts.slice(1) : parts;
  if (stops.length < 2) throw new Error(`Not a gradient: "${image}"`);
  return stops.map((stop) =>
    parseColour(stop.replace(/(\s+-?[\d.]+(%|px))+$/, '')),
  );
}

/** What an element paints behind its content: one colour, or every stop of its gradient. */
function ownBackground(element: Element): Colour[] {
  const read = (longhand: string) => {
    const value = resolveVariable(
      element,
      declared(element, [longhand, 'background']),
    );
    return /^(|none|inherit|initial)$/.test(value) ? 'transparent' : value;
  };
  const isImage = (value: string) => /gradient\(|url\(/.test(value);
  const image = read('background-image');
  const colour = read('background-color');
  const fill: Colour = isImage(colour) ? [0, 0, 0, 0] : parseColour(colour);
  if (!isImage(image)) return [fill];
  return gradientStops(image).map((stop) =>
    fill[3] === 0 ? stop : blendColours(stop, fill),
  );
}

/**
 * The colours behind an element: every background from the page to the element,
 * one over the other. A gradient gives one colour for each of its stops.
 */
export function surfacesBehind(
  element: Element | null,
  page: string,
): Colour[] {
  if (!element) return [parseColour(page)];
  const own = ownBackground(element);
  return surfacesBehind(element.parentElement, page).flatMap((behind) =>
    own.map((colour) => blendColours(colour, behind)),
  );
}

const lowestContrast = (colour: Colour, surfaces: Colour[]) =>
  Math.min(
    ...surfaces.map((surface) =>
      colourContrast(blendColours(colour, surface), surface),
    ),
  );

/** Lowest contrast of the text, or of an icon, against what is painted behind it. */
export function textContrast(element: Element, page: string) {
  return lowestContrast(textColour(element), surfacesBehind(element, page));
}

/** Lowest contrast of the border, or of the focus outline, against the surface the element sits on. */
export function outlineContrast(
  element: Element,
  page: string,
  line: 'border' | 'outline' = 'border',
) {
  const value = resolveVariable(
    element,
    declared(element, [`${line}-color`, line]),
  );
  const colour = /#[0-9a-f]+$|rgba?\([^)]*\)$/i.exec(value)?.[0] ?? value;
  return lowestContrast(
    parseColour(colour),
    surfacesBehind(element.parentElement, page),
  );
}
