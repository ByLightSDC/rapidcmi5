import { type ReactNode } from 'react';
import { Box } from '@mui/material';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { getContrastRatio } from '@mui/system/colorManipulator';
import { render, screen } from '@testing-library/react';
import { linkOnFill } from '../../styles/theme/adapters';
import CollapsibleThing from './CollapsibleThing';
import { customMarkdownParser } from './MarkDownParser';
import MDMuiAlert from './components/MDMuiAlert';
import { rehypeLinkColours } from './rehypeLinkColours';

const card = '#161118';

/** The nearest value of a style that an element sets or receives from its parents. */
const nearest = (element: Element | null, property: string): string => {
  if (!element) return '';
  const value = getComputedStyle(element).getPropertyValue(property);
  return value && value !== 'rgba(0, 0, 0, 0)' && value !== 'transparent'
    ? value
    : nearest(element.parentElement, property);
};

/** Shows content on the dark card of an activity and returns the colours of its link. */
const getLink = (mode: 'light' | 'dark', paper: string, content: ReactNode) => {
  const theme = createTheme({
    palette: { mode, background: { paper } },
  });
  render(
    <ThemeProvider theme={theme}>
      <Box sx={{ backgroundColor: card, ...linkOnFill(card) }}>{content}</Box>
    </ThemeProvider>,
  );
  const link = screen.getByRole('link', { hidden: true });
  return {
    fill: nearest(link, 'background-color'),
    colour: nearest(link, '--rc-link-on-fill'),
  };
};

const link = <a href="https://example.org/">the guide</a>;

describe.each([
  { mode: 'light', paper: '#FFFFFF', fill: 'rgb(255, 255, 255)' },
  { mode: 'dark', paper: '#161118', fill: 'rgb(22, 17, 24)' },
  { mode: 'light', paper: '#003366', fill: 'rgb(0, 51, 102)' },
] as const)(
  'a link in a callout of a quiz question, $mode mode on $paper',
  ({ mode, paper, fill }) => {
    it.each([
      [
        'that is always open',
        <MDMuiAlert admonitionType="note">{link}</MDMuiAlert>,
      ],
      [
        'that opens',
        <CollapsibleThing
          admonitionType="note"
          keyPrefix="accordion"
          lookupState={{ current: { accordions: 0 } }}
        >
          {link}
        </CollapsibleThing>,
      ],
    ])('is readable in a callout %s', (_name, callout) => {
      const shown = getLink(mode, paper, callout);
      expect(shown.fill).toBe(fill);
      expect(getContrastRatio(shown.colour, shown.fill)).toBeGreaterThanOrEqual(
        4.5,
      );
    });
  },
);

describe('a block that the author painted in a quiz question', () => {
  /** The style of an HTML element after the links in it got their colour. */
  const getStyle = (style?: string) => {
    const element = { type: 'element', properties: { style } };
    rehypeLinkColours()({ type: 'root', children: [element] });
    return element.properties.style;
  };

  it.each([
    ['background-color: #FFFFFF', '#165F6C'],
    ['color: red; background: #000000', '#BDE6EB'],
    ['background: #000000; background: #FFFFFF !important', '#165F6C'],
    ['background: linear-gradient(#FFFFFF, #D6E4F7)', 'initial'],
    ['background-color: white', 'initial'],
  ])('gives its links a colour for the fill in "%s"', (style, colour) => {
    expect(getStyle(style)).toBe(`${style};--rc-link-on-fill:${colour}`);
  });

  it.each([undefined, 'color: red', 'background: transparent'])(
    'keeps the link colour around it with the style "%s"',
    (style) => {
      expect(getStyle(style)).toBe(style);
    },
  );

  it('reaches the links of a painted division', () => {
    const { div: Division } = customMarkdownParser();
    const node = {
      type: 'element',
      properties: { style: 'background-color: #FFFFFF' },
    };
    rehypeLinkColours()(node);

    expect(
      getLink('light', '#FFFFFF', <Division node={node}>{link}</Division>),
    ).toEqual({ fill: 'rgb(255, 255, 255)', colour: '#165F6C' });
  });
});
