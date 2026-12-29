import * as Mdast from 'mdast';
import { normalizeTableCellChildren } from '../../util/mdastHelpers';
import {
  cellContentsForEditor,
  cellContentsFromBlocks,
  readStoredMedia,
} from './cellContents';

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

  it('writes a break inside a media as a line break of a cell', () => {
    const video = (children: Mdast.PhrasingContent[]) =>
      ({ ...jsx('video', children), type: 'mdxJsxTextElement' }) as never;
    expect(
      cellContentsFromBlocks([
        paragraph(video([text('a'), { type: 'break' }])),
      ]),
    ).toEqual([video([text('a'), lineBreak])]);
  });

  it('reads a media that the editor wrote as HTML or with escapes', () => {
    const src = 'a&amp;b.webm';
    const escaped = 'a&amp;amp;b.webm';
    const video = (children: unknown[], src: string, data?: object) =>
      ({ ...jsx('video', children, { src }), ...(data && { data }) }) as never;
    const source = (src: string) => jsx('source', [], { src });
    expect(
      cellContentsFromBlocks([
        paragraph(
          { type: 'html', value: `<video src="${escaped}"></video>` },
          video([source(escaped)], escaped, { isEscaped: true }),
          video([], escaped),
        ),
      ]),
    ).toEqual([video([], src), video([source(src)], src), video([], escaped)]);
  });

  it('puts back a media that the editor writes in another way', () => {
    const stored = jsx('video', [text('a')], { src: 'a.webm', loop: 'loop' });
    const written = jsx('video', [text('a')], { src: 'a.webm' });
    const changed = jsx('video', [text('a')], { src: 'b.webm' });
    const blocks = (...nodes: unknown[]) => [paragraph(...(nodes as never[]))];
    const media = readStoredMedia([stored as never], blocks(written));
    expect(cellContentsFromBlocks(blocks(written, changed), media)).toEqual([
      stored,
      changed,
    ]);
    expect(
      readStoredMedia([stored as never], blocks(written, changed)).size,
    ).toBe(0);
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

  it('keeps a media with its files, without scripts and expressions', () => {
    const file = { src: 'https://example.com/lake.webm' };
    const read = (attributes: object) =>
      normalizeTableCellChildren([
        jsx('video', [jsx('source', [], attributes), text('a')], attributes),
      ] as never);
    const kept = { ...file, loop: '', muted: null };
    expect(
      read({
        ...kept,
        onplay: 'go()',
        ONERROR: 'go()',
        poster: 'javascript:go()',
        title: { type: 'mdxJsxAttributeValueExpression', value: 'go()' },
      }),
    ).toEqual([jsx('video', [jsx('source', [], kept), text('a')], kept)]);
    // Without an address that opens a file, only the words are left.
    for (const src of ['', 'JavaScript:go()', 'data:text/html,a', 'http://[']) {
      expect(read({ src })).toEqual([text('a')]);
    }
    for (const src of ['lake.webm', 'data:video/webm;base64,AAAA']) {
      expect(read({ src })).toEqual([
        jsx('video', [jsx('source', [], { src }), text('a')], { src }),
      ]);
    }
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

  it('gives the cell editor a media with the attributes of a cell only', () => {
    const attributes = { SRC: 'a.webm', onplay: 'go()', src: 'b.webm' };
    const refused = { src: 'javascript:go()' };
    expect(
      cellContentsForEditor([
        jsx('video', [text('a')], attributes),
        jsx('video', [jsx('source', [], refused), text('b')], refused),
      ] as never),
    ).toEqual([jsx('video', [text('a')], { src: 'a.webm' }), text('b')]);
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
