import {
  blend,
  decomposeColor,
  getLuminance,
  hslToRgb,
} from '@mui/system/colorManipulator';
import { fillColours, linkOnColours } from '../../styles/theme/adapters';
import { colourExtremes, namedColours } from '../../styles/theme/namedColours';

interface HtmlNode {
  type: string;
  properties?: Record<string, unknown>;
  children?: HtmlNode[];
}

/** The CSS variable that the link styles of the editor read first. */
export const linkVariable = '--rc-link-on-fill';

const image = /url\([^)]*\)?/gi;
const gradient =
  /(?:repeating-)?(?:linear|radial|conic)-gradient\((?:[^()]|\([^()]*\))*\)/gi;
const colourOrWord = /#[\da-f]+|(?:rgb|hsl)a?\([^()]*\)|[-\w.%]+/gi;
const hexColour = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const callout = /\b(?:admonition|collapsible)\b/;

const toNumber = (text: string, whole: number) =>
  text.endsWith('%') ? (Number(text.slice(0, -1)) / 100) * whole : Number(text);

/** The red, green, blue and opacity of a CSS colour, or none when it cannot be read. */
function readColour(text: string): number[] {
  const colour = namedColours.get(text.toLowerCase()) ?? text;
  if (hexColour.test(colour)) return decomposeColor(colour).values;
  const [, model, list = ''] = /^(rgb|hsl)a?\(([^()]*)\)$/i.exec(colour) ?? [];
  if (!model) return [];
  const [first = '', second = '', third = '', opacity = '1'] = list
    .trim()
    .split(/[\s,/]+/);
  const solid =
    model.toLowerCase() === 'rgb'
      ? [first, second, third].map((value) => toNumber(value, 255))
      : decomposeColor(
          hslToRgb(
            `hsl(${Number(first.replace(/deg$/i, ''))}, ${second}, ${third})`,
          ),
        ).values;
  return [...solid, toNumber(opacity, 1)];
}

/** Paints a colour, which may be translucent, over the solid colour behind it. */
function paint(text: string, behind: string): string | undefined {
  const [red, green, blue, opacity = 1] = readColour(text);
  if (![red, green, blue, opacity].every(Number.isFinite)) return undefined;
  return blend(
    behind,
    `rgb(${red}, ${green}, ${blue})`,
    Math.min(Math.max(opacity, 0), 1),
  );
}

/** The colours of a gradient, with three between each two, as a link can lie on any of them. */
const withColoursBetween = (stops: string[]) =>
  stops.flatMap((stop, index) =>
    index + 1 < stops.length
      ? [0, 0.25, 0.5, 0.75].map((part) => blend(stop, stops[index + 1], part))
      : [stop],
  );

/**
 * The colours that the style of an element shows, over the colours behind it. There
 * are none when it has no background, or one that cannot be read, such as an image.
 */
function shownColours(style: string, behind: string[]): string[] {
  let colour = '';
  let layers = '';
  for (const rule of style.split(';')) {
    const [name, ...rest] = rule.split(':');
    const text = rest.join(':').trim();
    // The browser refuses a value with a priority from React, so it paints nothing.
    const value = /!important/i.test(text) ? '' : text;
    const property = name.trim().toLowerCase();
    if (property === 'background' || property === 'background-color') {
      colour = value.replace(gradient, ' ').replace(image, ' ').trim();
    }
    if (property === 'background' || property === 'background-image') {
      layers = value;
    }
  }
  if (colour.toLowerCase() === 'transparent') colour = '';
  const gradients = layers.match(gradient) ?? [];

  return behind.flatMap((base) => {
    const solid = (colour.match(colourOrWord) ?? [])
      .map((word) => paint(word, base))
      .find(Boolean);
    if (!gradients.length) return solid ? [solid] : [];
    return gradients.flatMap((layer) =>
      withColoursBetween(
        fillColours(
          layer.replace(
            colourOrWord,
            (word) => paint(word, solid ?? base) ?? word,
          ),
        ),
      ),
    );
  });
}

/** The darkest and the lightest colour, which stand for the ones between them. */
const extremes = (colours: string[]) => {
  const sorted = [...colours].sort((a, b) => getLuminance(a) - getLuminance(b));
  return [...new Set([sorted[0], sorted[sorted.length - 1]])];
};

/** The colours of a surface of the theme, or black and white when they cannot be read. */
const surface = (fill = '') => {
  const colours = fillColours(fill);
  return colours.length ? extremes(colours) : [...colourExtremes];
};

/**
 * Gives the links in each element that the author painted in raw HTML a colour for
 * what that element shows. Without it they inherit the link colour of the surface
 * around it, which is the activity card or a callout.
 */
export const rehypeLinkColours = (fills: {
  card?: string;
  callout?: string;
}) => {
  const colourLinks = (
    { properties, children }: HtmlNode,
    behind: string[],
  ) => {
    let inside = behind;
    if (callout.test(String(properties?.['className'] ?? ''))) {
      inside = surface(fills.callout);
    }
    const style = properties?.['style'];
    if (properties && typeof style === 'string') {
      const colours = shownColours(style, inside);
      if (colours.length) {
        properties['style'] =
          `${style};${linkVariable}:${linkOnColours(colours)}`;
        inside = extremes(colours);
      }
    }
    children?.forEach((child) => colourLinks(child, inside));
  };
  return (tree: HtmlNode) => colourLinks(tree, surface(fills.card));
};
