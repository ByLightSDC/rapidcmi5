import { MdxJsxFlowElement } from 'mdast-util-mdx';
import {
  $createParagraphNode,
  $getRoot,
  createEditor,
  ParagraphNode,
} from 'lexical';
import { LexicalVideoVisitor } from './LexicalVideoVisitor';
import { MdastJsxVideoVisitor } from './MdastVideoVisitor';
import { VideoNode } from './VideoNode';

jest.mock('./VideoEditor', () => ({ VideoEditor: () => null }));
jest.mock('@rapid-cmi5/ui', () => ({
  useTimeStampUUID: () => ({ generateId: () => 'generated-id' }),
}));

type ImportParams = Parameters<typeof MdastJsxVideoVisitor.visitNode>[0];

const element = (
  name: string,
  attributes: Record<string, unknown>,
  children: unknown[] = [],
) =>
  ({
    type: 'mdxJsxFlowElement',
    name,
    attributes: Object.entries(attributes).map(([key, value]) => ({
      type: 'mdxJsxAttribute',
      name: key,
      value,
    })),
    children,
  }) as MdxJsxFlowElement;

/** The value of an attribute that is written as `name={...}`. */
const expression = {
  type: 'mdxJsxAttributeValueExpression',
  value: '"./expression"',
};

/** Imports the element and returns the source and caption it ends up with. */
const importVideo = (
  mdastNode: MdxJsxFlowElement,
  onImport?: (node: VideoNode) => void,
) => {
  let result: { src: string; captionSrc?: string } | undefined;
  createEditor({ nodes: [VideoNode] }).update(
    () => {
      const lexicalParent: ParagraphNode = $createParagraphNode();
      $getRoot().append(lexicalParent);
      MdastJsxVideoVisitor.visitNode({
        mdastNode,
        lexicalParent,
        // The visitor ignores actions, descriptors, metadata and the Markdown parent.
      } as unknown as ImportParams);
      const node = lexicalParent.getFirstChild<VideoNode>();
      if (node) {
        onImport?.(node);
      }
      result = node
        ? { src: node.getSrc(), captionSrc: node.getCaptionSrc() }
        : undefined;
    },
    { discrete: true },
  );
  return result;
};

const saveVideo = (mdastNode: MdxJsxFlowElement) => {
  const appendToParent = jest.fn();
  importVideo(mdastNode, (lexicalNode) => {
    LexicalVideoVisitor.visitLexicalNode?.({
      lexicalNode,
      mdastParent: { type: 'root', children: [] },
      actions: {
        appendToParent,
        addAndStepInto: jest.fn(),
        visitChildren: jest.fn(),
        visit: jest.fn(),
        nextVisitor: jest.fn(),
        registerReferredComponent: jest.fn(),
      },
    });
  });
  const saved = new DOMParser()
    .parseFromString(appendToParent.mock.calls[0][1].value, 'text/html')
    .querySelector('video');
  if (!saved) {
    throw new Error('Expected a saved video.');
  }
  saved.removeAttribute('data-video-id');
  return element(
    'video',
    Object.fromEntries(
      Array.from(saved.attributes, ({ name, value }) => [name, value]),
    ),
  );
};

describe('MdastJsxVideoVisitor', () => {
  it('reads the file from the first source element that names one', () => {
    expect(
      importVideo(
        element('video', { controls: 'true' }, [
          element('source', { type: 'video/mp4' }),
          element('source', { src: './demo.mp4' }),
          element('source', { src: './other.mp4' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp4', captionSrc: undefined });
  });

  it('finds a source element that shares a line with fallback text', () => {
    expect(
      importVideo(
        element('video', {}, [
          {
            type: 'paragraph',
            children: [
              element('source', { src: './demo.mp4' }),
              { type: 'text', value: 'Not supported.' },
            ],
          },
        ]),
      )?.src,
    ).toBe('./demo.mp4');
  });

  it('reads the caption file from a track element', () => {
    expect(
      importVideo(
        element('video', { src: './demo.mp4' }, [
          element('track', { src: './demo.vtt' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp4', captionSrc: './demo.vtt' });
  });

  it.each(['data-caption-src', 'captions'])(
    'keeps the nested track across saves when %s is empty',
    (attribute) => {
      const source = element('video', { src: './demo.mp4', [attribute]: '' }, [
        element('track', { kind: 'captions', src: './demo.vtt' }),
      ]);
      expect(importVideo(source)?.captionSrc).toBe('./demo.vtt');
      const saved = saveVideo(source);
      expect(saved.attributes).toContainEqual({
        type: 'mdxJsxAttribute',
        name: 'data-caption-src',
        value: './demo.vtt',
      });
      expect(saveVideo(saved)).toEqual(saved);
    },
  );

  it('skips a chapters track that comes before the captions', () => {
    expect(
      importVideo(
        element('video', { src: './demo.mp4' }, [
          element('track', { kind: 'chapters', src: './chapters.vtt' }),
          element('track', { kind: 'captions', src: './captions.vtt' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp4', captionSrc: './captions.vtt' });
  });

  it.each(['Subtitles', 'CAPTIONS'])('accepts the track kind %s', (kind) => {
    expect(
      importVideo(
        element('video', { src: './demo.mp4' }, [
          element('track', { kind, src: './demo.vtt' }),
        ]),
      )?.captionSrc,
    ).toBe('./demo.vtt');
  });

  it.each(['metadata', 'descriptions', ''])(
    'does not show a track of kind "%s" as captions',
    (kind) => {
      expect(
        importVideo(
          element('video', { src: './demo.mp4' }, [
            element('track', { kind, src: './demo.vtt' }),
          ]),
        ),
      ).toEqual({ src: './demo.mp4', captionSrc: undefined });
    },
  );

  it('prefers the attributes of the element itself', () => {
    expect(
      importVideo(
        element(
          'video',
          { src: './own.mp4', 'data-caption-src': './own.vtt' },
          [
            element('source', { src: './demo.mp4' }),
            element('track', { src: './demo.vtt' }),
          ],
        ),
      ),
    ).toEqual({ src: './own.mp4', captionSrc: './own.vtt' });
  });

  it('skips a source or track that is written as an expression', () => {
    expect(
      importVideo(
        element('video', {}, [
          element('source', { src: expression }),
          element('source', { src: './demo.mp4' }),
          element('track', { src: expression }),
          element('track', { src: './demo.vtt' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp4', captionSrc: './demo.vtt' });
  });

  it('adds nothing when the only source is an expression', () => {
    expect(
      importVideo(
        element('video', {}, [element('source', { src: expression })]),
      ),
    ).toBeUndefined();
  });

  it('adds nothing when no file is named', () => {
    expect(importVideo(element('video', { controls: 'true' }))).toBeUndefined();
  });
});
