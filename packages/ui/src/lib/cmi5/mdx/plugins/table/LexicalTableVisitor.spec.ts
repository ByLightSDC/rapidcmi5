import { toHtml } from 'hast-util-to-html';
import type { Handler } from 'mdast-util-to-hast';
import { cellToHastOptions } from './cellContents';
import { LexicalTableVisitor } from './LexicalTableVisitor';
import { MdastJsxTableVisitor } from './MdastJsxTableVisitor';

jest.mock('./TableNode', () => ({
  $isTableNode: jest.fn(),
  $createTableNode: (mdastNode: unknown) => mdastNode,
}));

beforeEach(() => jest.mocked(toHtml).mockReturnValue(''));

const handlers: Record<string, Handler | undefined> =
  cellToHastOptions.handlers ?? {};
const state = { all: (node: { children: unknown[] }) => node.children };
const jsx = (name: string, attributes: object[] = []) => ({
  type: 'mdxJsxTextElement',
  name,
  attributes,
  children: ['child'],
});
const toHast = (node: { type: string }) =>
  (handlers[node.type] ?? cellToHastOptions.unknownHandler)?.(
    state as never,
    node,
    undefined,
  );

/** Returns the tree and the options given to the HTML serializer. */
function exportTable(hProperties: Record<string, string>) {
  const mdastNode = {
    type: 'table',
    children: [{ type: 'tableRow', children: [] }],
    data: { hProperties },
  };
  LexicalTableVisitor.visitLexicalNode?.({
    actions: { appendToParent: jest.fn() },
    lexicalNode: { getMdastNode: () => mdastNode },
  } as never);
  return jest.mocked(toHtml).mock.lastCall as unknown as [
    { properties: Record<string, string> },
    object,
  ];
}

describe('exporting the content of a cell', () => {
  it('keeps the tag and attributes of an inline element', () => {
    const style = {
      type: 'mdxJsxAttribute',
      name: 'style',
      value: 'color: red',
    };
    expect(toHast(jsx('span', [style]))).toEqual({
      type: 'element',
      tagName: 'span',
      properties: { style: 'color: red' },
      children: ['child'],
    });
  });

  it('keeps an attribute without a value, but not an expression', () => {
    const attribute = (name: string, value: unknown) => ({
      type: 'mdxJsxAttribute',
      name,
      value,
    });
    const expression = { type: 'mdxJsxAttributeValueExpression', value: '1' };
    const attributes = [
      attribute('hidden', null),
      attribute('title', ''),
      attribute('id', expression),
    ];
    expect(toHast(jsx('span', attributes))).toHaveProperty('properties', {
      hidden: true,
      title: '',
    });
  });

  it('writes only the children of an unsupported element', () => {
    const src = { type: 'mdxJsxAttribute', name: 'src', value: 'x' };
    for (const name of ['iframe', 'table', 'Custom']) {
      expect(toHast(jsx(name, [src]))).toEqual(['child']);
    }
    for (const name of ['script', 'style']) {
      expect(toHast(jsx(name, [src]))).toEqual([]);
    }
  });

  it('keeps the children of a node without a handler', () => {
    const node = { type: 'unsupported', children: ['child'] };
    expect(toHast(node)).toEqual(['child']);
  });

  it('writes a highlight as a mark', () => {
    expect(
      toHast({ type: 'highlight', children: ['child'] } as never),
    ).toMatchObject({ tagName: 'mark', children: ['child'] });
  });

  it('closes void elements, which the MDX parser requires', () => {
    expect(exportTable({})[1]).toMatchObject({ closeSelfClosing: true });
  });

  it('writes a line break in an attribute as a reference', () => {
    const html = '<td title="a > b\n\nc">1 &#x3C; 2\n<br /></td>';
    jest.mocked(toHtml).mockReturnValue(html);
    const appendToParent = jest.fn();
    LexicalTableVisitor.visitLexicalNode?.({
      actions: { appendToParent },
      lexicalNode: {
        getMdastNode: () => ({ type: 'table', children: [{ children: [] }] }),
      },
    } as never);
    expect(appendToParent.mock.lastCall[1].value).toBe(
      '<td title="a > b&#10;&#10;c">1 &#x3C; 2\n<br /></td>',
    );
  });
});

describe('striped rows', () => {
  const stripes = {
    'data-striped': 'true',
    'data-stripe-odd': '#111111',
    'data-stripe-even': '#222222',
  };
  const variables = '--stripe-odd: #111111; --stripe-even: #222222;';

  it('are read back from a saved table', () => {
    const append = jest.fn();
    const attributes = { ...stripes, 'data-content-width': 'small' };
    MdastJsxTableVisitor.visitNode({
      mdastNode: {
        type: 'mdxJsxFlowElement',
        name: 'table',
        attributes: Object.entries(attributes).map(([name, value]) => ({
          type: 'mdxJsxAttribute',
          name,
          value,
        })),
        children: [],
      },
      lexicalParent: { append },
    } as never);
    expect(append.mock.lastCall[0].data.hProperties).toEqual({
      ...stripes,
      contentWidth: 'small',
    });
  });

  it('replace the colors of an earlier save', () => {
    const earlier = '--stripe-odd: #333333; --stripe-even: #444444;';
    const getStyle = (style: string) =>
      exportTable({ ...stripes, style })[0].properties['style'];
    expect(getStyle(`border-width: 1px; ${earlier} ${earlier}`)).toBe(
      `border-width: 1px; ${variables}`,
    );
    expect(getStyle(earlier)).toBe(variables);
  });

  it('are separated from a style that does not end with a semicolon', () => {
    const getStyle = (style: string) =>
      exportTable({ ...stripes, style })[0].properties['style'];
    const expected = `width:90%; ${variables}`;
    expect(getStyle('width:90%')).toBe(expected);
    expect(getStyle('width:90%;')).toBe(expected);
    expect(getStyle(`width:90% ${variables}`)).toBe(expected);
  });
});
