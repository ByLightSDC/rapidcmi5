import * as Mdast from 'mdast';
import { normalizeTableCellChildren } from '../../util/mdastHelpers';
import { cellContentsForEditor, cellContentsFromBlocks } from './cellContents';

const text = (value: string): Mdast.Text => ({ type: 'text', value });
const paragraph = (...children: Mdast.PhrasingContent[]): Mdast.Paragraph => ({
  type: 'paragraph',
  children,
});
const lineBreak: Mdast.Html = { type: 'html', value: '<br />' };

describe('cellContentsFromBlocks', () => {
  it('returns the children of a single paragraph unchanged', () => {
    const children = [text('one')];
    expect(cellContentsFromBlocks([paragraph(...children)])).toEqual(children);
  });

  it('keeps every paragraph, separated by line breaks', () => {
    expect(
      cellContentsFromBlocks([
        paragraph(text('one')),
        paragraph(),
        paragraph({ type: 'strong', children: [text('two')] }),
      ]),
    ).toEqual([
      text('one'),
      lineBreak,
      lineBreak,
      { type: 'strong', children: [text('two')] },
    ]);
  });

  it('keeps the lines of a pasted list', () => {
    const item = (value: string): Mdast.ListItem => ({
      type: 'listItem',
      children: [paragraph(text(value))],
    });
    expect(
      cellContentsFromBlocks([
        paragraph(text('intro')),
        { type: 'list', children: [item('one'), item('two')] },
      ]),
    ).toEqual([text('intro'), lineBreak, text('one'), lineBreak, text('two')]);
  });

  it('writes a newline inside a text as a line break', () => {
    expect(
      cellContentsFromBlocks([
        paragraph(text('one\n- two'), {
          type: 'link',
          url: '#',
          children: [text('three\n')],
        }),
      ]),
    ).toEqual([
      text('one'),
      lineBreak,
      text('- two'),
      { type: 'link', url: '#', children: [text('three'), lineBreak] },
    ]);
  });
});

const jsx = (name: string, children: unknown[], attributes: object = {}) => ({
  type: 'mdxJsxTextElement',
  name,
  attributes: Object.entries(attributes).map(([name, value]) => ({
    type: 'mdxJsxAttribute',
    name,
    value,
  })),
  children,
});

describe('reading a cell back', () => {
  it('keeps inline elements with their attributes', () => {
    const kept = [
      jsx('span', [text('red')], { style: 'color: red' }),
      jsx('u', [text('under')]),
      jsx('strong', [text('bold')]),
      jsx('a', [text('tab')], { href: '/x', target: '_blank' }),
      jsx('img', [], { src: 'a.png' }),
    ];
    expect(normalizeTableCellChildren(kept as never)).toEqual(kept);
  });

  it('reads an element that the author put on its own line', () => {
    const block = {
      ...jsx('strong', [{ type: 'paragraph', children: [text('a')] }]),
      type: 'mdxJsxFlowElement',
    };
    expect(normalizeTableCellChildren([block] as never)).toEqual([
      jsx('strong', [text('a')]),
    ]);
  });

  it('unwraps unsupported elements but discards scripts and styles at any depth', () => {
    const names = ['div', 'table', 'iframe', 'button', 'Custom'];
    const blocked = [
      ...names.map((name) => jsx(name, [text(name)])),
      jsx('script', [text('gone')]),
      jsx('style', [text('gone')]),
    ];
    const kept = names.map(text);
    expect(
      normalizeTableCellChildren([
        text('a'),
        ...blocked,
        jsx('span', [text('b'), ...blocked]),
        { type: 'strong', children: [text('c'), ...blocked] },
        { type: 'list', children: [] },
      ] as never),
    ).toEqual([
      text('a'),
      ...kept,
      jsx('span', [text('b'), ...kept]),
      { type: 'strong', children: [text('c'), ...kept] },
    ]);
  });

  it('keeps the line breaks of a saved table', () => {
    const br = {
      type: 'mdxJsxTextElement',
      name: 'br',
      attributes: [],
      children: [],
    };
    const expected = [text('one'), lineBreak, text('two')];
    const inline = [text('one'), br, text('two')];
    expect(normalizeTableCellChildren(inline as never)).toEqual(expected);
    expect(
      normalizeTableCellChildren([
        { type: 'paragraph', children: inline },
      ] as never),
    ).toEqual(expected);
  });

  it('gives the cell editor break nodes it can import', () => {
    expect(
      cellContentsForEditor([
        text('one'),
        lineBreak,
        { type: 'strong', children: [text('two'), lineBreak] },
        jsx('br', []) as never,
      ]),
    ).toEqual([
      text('one'),
      { type: 'break' },
      { type: 'strong', children: [text('two'), { type: 'break' }] },
      { type: 'break' },
    ]);
  });

  it('gives the cell editor the Markdown nodes it formats text from', () => {
    expect(
      cellContentsForEditor([
        jsx('strong', [text('a'), jsx('em', [text('b')])]),
        jsx('del', [text('c')]),
        jsx('mark', [text('d')]),
        jsx('a', [jsx('strong', [text('e')])], { href: '/x', title: 't' }),
        // A Markdown link cannot hold a target, so this one stays an element.
        jsx('a', [text('f')], { href: '/y', target: '_blank' }),
        jsx('a', [text('g')], { id: 'anchor' }),
        jsx('strong', [text('h')], { class: 'own' }),
      ] as never),
    ).toEqual([
      {
        type: 'strong',
        children: [text('a'), { type: 'emphasis', children: [text('b')] }],
      },
      { type: 'delete', children: [text('c')] },
      { type: 'highlight', children: [text('d')] },
      {
        type: 'link',
        url: '/x',
        title: 't',
        children: [{ type: 'strong', children: [text('e')] }],
      },
      {
        ...jsx('a', [text('f')], { href: '/y', target: '_blank' }),
        data: { isInCell: true },
      },
      text('g'),
      jsx('strong', [text('h')], { class: 'own' }),
    ]);
  });
});
