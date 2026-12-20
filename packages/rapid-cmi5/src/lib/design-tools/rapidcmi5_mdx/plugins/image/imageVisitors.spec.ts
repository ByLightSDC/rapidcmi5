import * as Mdast from 'mdast';
import { $isLinkNode, LinkNode } from '@lexical/link';
import { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  createEditor,
  ElementNode,
  LexicalEditor,
  LexicalNode,
} from 'lexical';
import { $createImageNode, $isImageNode, ImageNode } from './ImageNode';
import { LexicalImageVisitor } from './LexicalImageVisitor';
import { MdastJsxImageVisitor } from './MdastImageVisitor';

jest.mock('./ImageEditor', () => ({ ImageEditor: () => null }));
jest.mock('@rapid-cmi5/ui', () => ({
  useTimeStampUUID: () => ({ generateId: () => 'generated-id' }),
}));

type JsxElement = MdxJsxTextElement | MdxJsxFlowElement;
type ImportParams = Parameters<typeof MdastJsxImageVisitor.visitNode>[0];
type ExportParams = Parameters<
  NonNullable<typeof LexicalImageVisitor.visitLexicalNode>
>[0];

const BOLD = 1;

const jsx = (
  type: JsxElement['type'],
  name: string,
  attributes: Record<string, string>,
  children: Mdast.Nodes[] = [],
) =>
  ({
    type,
    name,
    attributes: Object.entries(attributes).map(([key, value]) => ({
      type: 'mdxJsxAttribute',
      name: key,
      value,
    })),
    children,
  }) as JsxElement;

const inline = jsx.bind(null, 'mdxJsxTextElement');
const block = jsx.bind(null, 'mdxJsxFlowElement');
const text = (value: string): Mdast.Text => ({ type: 'text', value });
const directive = (type: string, name: string, children: Mdast.Nodes[] = []) =>
  ({ type, name, attributes: {}, children }) as Mdast.Nodes;
const parent = (type: string, ...children: Mdast.Nodes[]) =>
  ({ type, children }) as Mdast.Nodes;

/** Writes a Lexical tree as text, for example `paragraph(link[/a](Go))`. */
const describeNode = (node: LexicalNode): string => {
  if ($isTextNode(node)) {
    return node.hasFormat('bold')
      ? `bold(${node.getTextContent()})`
      : node.getTextContent();
  }
  if ($isImageNode(node)) {
    const href = node.getHref();
    return `image[${node.getSrc()}${href ? ` -> ${href}` : ''}]`;
  }
  const title = $isLinkNode(node) && node.getTitle();
  const target = $isLinkNode(node)
    ? `[${node.getURL()}${title ? ` "${title}"` : ''}]`
    : '';
  const children = $isElementNode(node) ? node.getChildren() : [];
  return `${node.getType()}${target}(${children.map(describeNode).join('')})`;
};

/**
 * Reads the imported nodes inside a headless Lexical editor update.
 * The shared jest setup replaces the markdown parser and the MDXEditor package
 * with mocks, so the importer is reproduced here for the few node types used.
 */
const readImportedNodes = (
  read: (editor: LexicalEditor) => string,
  ...nodes: Mdast.Nodes[]
) => {
  const editor = createEditor({
    nodes: [ImageNode, LinkNode],
    onError: (error) => {
      throw error;
    },
  });
  const formats = new Map<unknown, number>();

  const visitChildren = (mdastParent: Mdast.Parents, into: LexicalNode) =>
    mdastParent.children.forEach((child) => visit(child, into, mdastParent));

  const visit = (
    mdastNode: Mdast.Nodes,
    lexicalParent: LexicalNode,
    mdastParent: Mdast.Parents,
  ) => {
    const element = lexicalParent as ElementNode;
    const { testNode } = MdastJsxImageVisitor;
    const parentFormat = formats.get(mdastParent) ?? 0;
    if (
      typeof testNode === 'function' &&
      testNode(mdastNode, {} as Parameters<typeof testNode>[1])
    ) {
      MdastJsxImageVisitor.visitNode({
        mdastNode,
        mdastParent,
        lexicalParent,
        actions: {
          visitChildren,
          getParentFormatting: () => parentFormat,
          addFormatting: (format: number, node: Mdast.Nodes = mdastNode) =>
            formats.set(node, format),
          getParentStyle: () => '',
          addStyle: jest.fn(),
        },
        // The visitor needs no descriptors, metadata, formatting removal or visitor chaining.
      } as unknown as ImportParams);
    } else if (mdastNode.type === 'text') {
      element.append($createTextNode(mdastNode.value).setFormat(parentFormat));
    } else if (mdastNode.type === 'strong') {
      formats.set(mdastNode, BOLD);
      visitChildren(mdastNode, lexicalParent);
    } else if (mdastNode.type === 'textDirective') {
      // The editor shows a text directive that it does not know as text.
      element.append($createTextNode(`:${mdastNode.name}`));
    } else if (
      mdastNode.type === 'leafDirective' &&
      mdastNode.name === 'youtube'
    ) {
      const paragraph = $createParagraphNode();
      element.append(paragraph.append($createTextNode('::youtube')));
    } else if ('name' in mdastNode) {
      const error = new Error(`Unsupported element ${mdastNode.name}`);
      error.name = 'UnrecognizedMarkdownConstructError';
      throw error;
    } else {
      const paragraph = $createParagraphNode();
      element.append(paragraph);
      visitChildren(mdastNode as Mdast.Parents, paragraph);
    }
  };

  let result = '';
  editor.update(
    () => {
      visitChildren(
        { type: 'root', children: nodes } as Mdast.Root,
        $getRoot(),
      );
      result = read(editor);
    },
    { discrete: true },
  );
  return result;
};

const importNodes = (...nodes: Mdast.Nodes[]) =>
  readImportedNodes(
    () => $getRoot().getChildren().map(describeNode).join('\n'),
    ...nodes,
  );

const $exportImage = (lexicalNode: ImageNode) => {
  const appendToParent = jest.fn();
  LexicalImageVisitor.visitLexicalNode?.({
    lexicalNode,
    mdastParent: { type: 'root', children: [] },
    actions: { appendToParent },
    // This exporter needs no traversal, visitor chaining or component registration actions.
  } as unknown as ExportParams);
  return appendToParent.mock.calls[0][1].value as string;
};

/** Saves an image and returns the markup that is written to the slide. */
const exportImage = (image: Parameters<typeof $createImageNode>[0]) => {
  let html = '';
  createEditor({ nodes: [ImageNode] }).update(
    () => {
      html = $exportImage($createImageNode(image));
    },
    { discrete: true },
  );
  return html;
};

const parseHtml = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html');

// The link plugin is mocked, so use Lexical's DOM export for the anchor.
const saveLinkedImage = (html: string) => {
  const doc = parseHtml(html);
  const attributes = (selector: string) =>
    Object.fromEntries(
      Array.from(
        doc.querySelector(selector)?.attributes ?? [],
        ({ name, value }) => [name, value],
      ),
    );
  const link = inline('a', attributes('a'), [
    inline('img', attributes('a > img')),
  ]);
  return readImportedNodes(
    (editor) => {
      const node = $getRoot().getFirstDescendant();
      if (!$isImageNode(node)) {
        throw new Error('Expected an image.');
      }
      const image = $exportImage(node);
      const parentNode = node.getParent();
      if (!$isLinkNode(parentNode)) {
        return image;
      }
      const { element } = parentNode.exportDOM(editor);
      if (!(element instanceof HTMLAnchorElement)) {
        throw new Error('Expected an anchor.');
      }
      element.innerHTML = image;
      return element.outerHTML;
    },
    parent('paragraph', link),
  );
};

describe('importing a link element', () => {
  it('keeps both the link title and the image title across two saves', () => {
    const saved = saveLinkedImage(
      '<a href="/map" title="Open map"><img src="./x.png" title="Floor plan" /></a>',
    );
    for (const html of [saved, saveLinkedImage(saved)]) {
      const link = parseHtml(html).querySelector('a');
      expect(link?.getAttribute('href')).toBe('/map');
      expect(link?.title).toBe('Open map');
      expect(link?.querySelector('img')?.getAttribute('src')).toBe('./x.png');
      expect(link?.querySelector('img')?.title).toBe('Floor plan');
    }
  });

  it('keeps the text and target of a link in a sentence', () => {
    expect(
      importNodes(
        parent(
          'paragraph',
          text('See '),
          inline('a', { href: '/guide', title: 'Guide' }, [text('the guide')]),
          text(' here.'),
        ),
      ),
    ).toBe('paragraph(See link[/guide "Guide"](the guide) here.)');
  });

  it('keeps an image wrapped in a link in a sentence', () => {
    expect(
      importNodes(
        parent(
          'paragraph',
          text('See '),
          inline('a', { href: '/map' }, [inline('img', { src: './map.png' })]),
          text(' here.'),
        ),
      ),
    ).toBe('paragraph(See image[./map.png -> /map] here.)');
  });

  it('keeps an image wrapped in a link on its own line', () => {
    expect(
      importNodes(
        block('a', { href: '/map' }, [block('img', { src: './map.png' })]),
      ),
    ).toBe('paragraph(image[./map.png -> /map])');
  });

  it('keeps an image next to text in the same link', () => {
    expect(
      importNodes(
        parent(
          'paragraph',
          inline('a', { href: '/map' }, [
            inline('img', { src: './map.png' }),
            text(' Map'),
          ]),
        ),
      ),
    ).toBe('paragraph(link[/map](image[./map.png] Map))');
  });

  it('places the link inside each block of a link that spans lines', () => {
    expect(
      importNodes(
        block('a', { href: '/map' }, [
          block('img', { src: './map.png' }),
          parent('paragraph', text('Open the map')),
          parent('blockquote', parent('paragraph', text('Quote'))),
        ]),
      ),
    ).toBe(
      [
        'paragraph(image[./map.png -> /map])',
        'paragraph(link[/map](Open the map))',
        'paragraph(paragraph(link[/map](Quote)))',
      ].join('\n'),
    );
  });

  it('keeps the formatting around a link', () => {
    expect(
      importNodes(
        parent(
          'paragraph',
          parent('strong', inline('a', { href: '/guide' }, [text('Guide')])),
        ),
      ),
    ).toBe('paragraph(link[/guide](bold(Guide)))');
  });

  it('keeps the text of an anchor without a target', () => {
    expect(
      importNodes(
        parent('paragraph', inline('a', { id: 'top' }, [text('Top')])),
      ),
    ).toBe('paragraph(Top)');
  });
});

describe('importing a link that holds an unsupported element', () => {
  const svg = inline('svg', {});
  const other = parent(
    'paragraph',
    inline('a', { href: '/other' }, [text('Other')]),
  );
  const keptOther = 'paragraph(link[/other](Other))';

  const inSentence = (...children: Mdast.Nodes[]) =>
    importNodes(
      parent(
        'paragraph',
        text('Start '),
        inline('a', { href: '/go', title: 'Go' }, children),
        text(' end.'),
      ),
      other,
    );

  it('keeps the link with its label', () => {
    expect(inSentence(svg, text('Read more'))).toBe(
      `paragraph(Start link[/go "Go"](Read more) end.)\n${keptOther}`,
    );
  });

  it('keeps the text next to an unsupported element at any depth', () => {
    expect(inSentence(parent('strong', svg, text('Read')), text(' more'))).toBe(
      `paragraph(Start link[/go "Go"](bold(Read) more) end.)\n${keptOther}`,
    );
  });

  it.each([
    [':help', [directive('textDirective', 'help')]],
    [
      'Module:Introduction',
      [text('Module'), directive('textDirective', 'Introduction')],
    ],
    [
      'Run :wq to save',
      [text('Run '), directive('textDirective', 'wq'), text(' to save')],
    ],
    ['Read more', [text('Read more')]],
  ])('keeps the whole label %s', (label, children) => {
    const saved = `paragraph(Start link[/go "Go"](${label}) end.)\n${keptOther}`;
    expect(inSentence(...children)).toBe(saved);
    expect(inSentence(svg, ...children)).toBe(saved);
  });

  it('keeps a supported block that has no children', () => {
    const youtube = directive('leafDirective', 'youtube');
    const saved = `paragraph(::youtube)\n${keptOther}`;
    expect(importNodes(block('a', { href: '/go' }, [youtube]), other)).toBe(
      saved,
    );
    expect(
      importNodes(
        block('a', { href: '/go' }, [block('svg', {}), youtube]),
        other,
      ),
    ).toBe(saved);
  });

  it('keeps the blocks around an unsupported container', () => {
    expect(
      importNodes(
        block('a', { href: '/go' }, [
          parent('paragraph', text('Before')),
          directive('containerDirective', 'unknown', [
            parent('paragraph', text('Inside')),
          ]),
          parent('paragraph', text('After')),
        ]),
      ),
    ).toBe('paragraph(link[/go](Before))\nparagraph(link[/go](After))');
  });

  it('keeps the formatting around the link', () => {
    expect(
      importNodes(
        parent(
          'paragraph',
          parent('strong', inline('a', { href: '/go' }, [svg, text('Go')])),
        ),
      ),
    ).toBe('paragraph(link[/go](bold(Go)))');
  });

  it.each([
    ['nothing else', [svg]],
    ['only spaces', [text(' '), svg, text(' ')]],
    ['only an element around it', [parent('strong', svg)]],
  ])('leaves out the link when it holds %s', (_name, children) => {
    expect(inSentence(...children)).toBe(
      `paragraph(Start  end.)\n${keptOther}`,
    );
  });

  it('keeps the text of an anchor without a target', () => {
    expect(
      importNodes(
        parent('paragraph', inline('a', { id: 'top' }, [svg, text('Top')])),
        other,
      ),
    ).toBe(`paragraph(Top)\n${keptOther}`);
  });

  it('keeps the other blocks of a link that spans lines', () => {
    expect(
      importNodes(
        block('a', { href: '/go' }, [
          block('svg', {}),
          parent('paragraph', text('Read more')),
        ]),
        other,
      ),
    ).toBe(`paragraph(link[/go](Read more))\n${keptOther}`);
  });

  it('still reports an unsupported element outside a link', () => {
    expect(() => importNodes(parent('paragraph', svg))).toThrow(
      'Unsupported element svg',
    );
  });
});

describe('saving an image', () => {
  it('writes the source when another attribute contains "src="', () => {
    const html = exportImage({
      src: './a.png',
      altText: 'Example of src= syntax',
    });
    const img = parseHtml(html).querySelector('img');
    expect(img?.getAttribute('src')).toBe('./a.png');
    expect(img?.alt).toBe('Example of src= syntax');
  });

  it.each(['./a"b.png', './a&quot;<b>.png', './a$&b$1.png'])(
    'writes the source %s so that it reads back unchanged',
    (src) => {
      const html = exportImage({ src, altText: '' });
      expect(html).toMatch(/ \/>$/);
      const img = parseHtml(html).querySelector('img');
      expect(img?.getAttribute('src')).toBe(src);
    },
  );

  it('writes a link target with a quote so that it reads back unchanged', () => {
    const href = '/q?a=1&b="2"';
    const html = exportImage({ src: './a.png', altText: '', href });
    const link = parseHtml(html).querySelector('a');
    expect(link?.getAttribute('href')).toBe(href);
    expect(link?.querySelector('img')?.getAttribute('src')).toBe('./a.png');
  });
});
