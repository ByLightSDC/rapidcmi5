import { linkOnFill } from '../../styles/theme/adapters';

interface HtmlNode {
  type: string;
  properties?: Record<string, unknown>;
  children?: HtmlNode[];
}

const backgrounds = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/gi;

/** The background that wins in the style of an element, without its priority. */
const getFill = (style: string) =>
  [...style.matchAll(backgrounds)]
    .at(-1)?.[1]
    .replace(/\s*!important\s*$/i, '')
    .trim();

/**
 * Gives the links in each element that the author painted in raw HTML a colour for
 * that fill. Without it they inherit the link colour of the activity card.
 */
export const rehypeLinkColours = () => {
  const colourLinks = ({ properties, children }: HtmlNode) => {
    const style = properties?.['style'];
    if (properties && typeof style === 'string') {
      const link = linkOnFill(getFill(style))['--rc-link-on-fill'];
      if (link) properties['style'] = `${style};--rc-link-on-fill:${link}`;
    }
    children?.forEach(colourLinks);
  };
  return colourLinks;
};
