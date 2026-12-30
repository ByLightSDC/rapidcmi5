import { type ReactNode } from 'react';
import { Box } from '@mui/material';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { getContrastRatio } from '@mui/system/colorManipulator';
import { render, screen } from '@testing-library/react';
import Markdown from 'react-markdown';
import { lightTheme } from '../../styles/muiTheme';
import { linkOnFill } from '../../styles/theme/adapters';
import { authorAttributesPlugin } from './authorAttributes';
import CollapsibleThing from './CollapsibleThing';
import { customMarkdownParser, parseStyleString } from './MarkDownParser';
import { MarkdownConvertorQuiz } from './MarkdownConvertor';
import MDMuiAlert from './components/MDMuiAlert';
import { linkVariable, rehypeLinkColours } from './rehypeLinkColours';

// Jest cannot load the Markdown packages, and the shared preset gives all of them and
// the store of the editor one mock. This one also shows what the converter hands on.
jest.mock('react-markdown', () => ({
  __esModule: true,
  Cell: jest.fn(),
  Action: jest.fn(),
  Signal: jest.fn(),
  default: jest.fn(() => null),
}));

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
  const colourLinks = rehypeLinkColours({ card, callout: '#FFFFFF' });

  /** The link colour that a tree of styled elements gives to its innermost element. */
  const getColour = (...elements: Record<string, unknown>[]) => {
    const nodes = elements.map((properties) => ({
      type: 'element',
      properties: { ...properties },
    }));
    colourLinks({
      type: 'root',
      children: [
        nodes.reduceRight((inner, node) => ({ ...node, children: [inner] })),
      ],
    });
    return nodes.map(({ properties }) => {
      const style = String('style' in properties ? properties['style'] : '');
      return style.split(`${linkVariable}:`)[1];
    });
  };
  const lowest = (colour: string, shown: string[]) =>
    Math.min(...shown.map((fill) => getContrastRatio(colour, fill)));

  // Each row names the colours that the browser shows on the dark card.
  it.each([
    ['background-color: #FFFFFF', ['#FFFFFF']],
    ['color: red; background: #000000', ['#000000']],
    ['background: rgba(255,255,255,0.1)', ['#2D292F']],
    ['background: rgb(255 255 255 / 10%)', ['#2D292F']],
    ['background: rgba(0,0,0,0.5)', ['#0B090C']],
    ['background: #FFFFFFE6', ['#E8E7E8']],
    ['background: hsla(0, 0%, 100%, 0.9)', ['#E8E7E8']],
    ['background: black', ['#000000']],
    ['background: navy', ['#000080']],
    ['background: White', ['#FFFFFF']],
    ['background: lightyellow', ['#FFFFE0']],
    [
      'background: linear-gradient(#000,#222)',
      ['#000000', '#111111', '#222222'],
    ],
    [
      'background: linear-gradient(to right, white, #D6E4F7 80%)',
      ['#FFFFFF', '#D6E4F7'],
    ],
    ['background-image: linear-gradient(white, ivory)', ['#FFFFFF', '#FFFFF0']],
    ['background: linear-gradient(transparent, black)', [card, '#000000']],
    ['background: #000 url(a.png)', ['#000000']],
    ['background: url(white.png) #FFF', ['#FFFFFF']],
  ])('gives its links a readable colour on "%s"', (style, shown) => {
    const [colour] = getColour({ style });
    expect(lowest(colour, shown)).toBeGreaterThanOrEqual(4.5);
  });

  it('takes the best link colour on a gradient that no colour can cover', () => {
    const shown = ['#000000', '#404040', '#808080', '#BFBFBF', '#FFFFFF'];
    const [colour] = getColour({
      style: 'background: linear-gradient(#000, #FFF)',
    });
    for (const other of [
      '#165F6C',
      '#BDE6EB',
      '#FFFFFF',
      '#000000',
      '#6F96FF',
    ]) {
      expect(lowest(colour, shown)).toBeGreaterThanOrEqual(
        lowest(other, shown),
      );
    }
  });

  it.each([
    'color: red',
    'background: none',
    'background: transparent',
    'background: #FFFFFF !important',
    'background: #000000; background: #FFFFFF !important',
    'background: url(a.png)',
    'background: var(--white)',
    'background: linear-gradient(var(--a), #FFF)',
    'background: constructor',
    'background: #FFFFF',
  ])('keeps the link colour around it with "%s"', (style) => {
    expect(getColour({ style })).toEqual([undefined]);
  });

  it('reads a translucent fill over the block or the callout around it', () => {
    const glass = { style: 'background: rgba(255,255,255,0.1)' };
    expect(getColour(glass)).toEqual(['#BDE6EB']);
    expect(getColour({ style: 'background: white' }, glass)).toEqual([
      '#165F6C',
      '#165F6C',
    ]);
    expect(getColour({ className: ['admonition', 'note'] }, glass)[1]).toBe(
      '#165F6C',
    );
  });

  it('reaches the links of a painted division', () => {
    const { div: Division } = customMarkdownParser();
    const node = {
      type: 'element',
      properties: { style: 'background-color: #FFFFFF' },
    };
    colourLinks(node);

    // The converter parses the style in the step after the links have been coloured.
    const style = parseStyleString(node.properties.style);
    expect(
      getLink('light', '#FFFFFF', <Division style={style}>{link}</Division>),
    ).toEqual({ fill: 'rgb(255, 255, 255)', colour: '#165F6C' });
  });

  it('leaves out the other CSS variables of an author, which never had an effect', () => {
    expect(
      Object.keys(parseStyleString(`--own: 1px; ${linkVariable}: #FFF`)),
    ).not.toContain('--own');
  });

  it('is coloured after the raw HTML has been read, while a style is still text', () => {
    render(
      <ThemeProvider theme={lightTheme}>
        <MarkdownConvertorQuiz markdown="Lake" />
      </ThemeProvider>,
    );
    const { rehypePlugins } = jest.mocked(Markdown).mock.lastCall?.[0] ?? {};
    expect(rehypePlugins?.at(-2)).toEqual([
      rehypeLinkColours,
      {
        card: lightTheme.activity.backgroundColor,
        callout: lightTheme.palette.background.paper,
      },
    ]);
    expect(rehypePlugins?.at(-1)).toBe(authorAttributesPlugin);
  });
});

it('uses embedded files only for media in quiz text', () => {
  render(
    <ThemeProvider theme={lightTheme}>
      <MarkdownConvertorQuiz markdown="Lake" />
    </ThemeProvider>,
  );
  const transform = jest.mocked(Markdown).mock.lastCall?.[0]?.urlTransform;
  const address = 'data:image/png;base64,AA==';
  const source = (tagName: string) =>
    transform?.(address, 'src', {
      type: 'element',
      tagName,
      properties: {},
      children: [],
    });
  expect(source('img')).toBe(address);
  expect(source('iframe')).toBeUndefined();
});
