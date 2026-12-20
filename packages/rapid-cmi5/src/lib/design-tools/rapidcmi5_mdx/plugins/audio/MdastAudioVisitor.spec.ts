import { MdxJsxFlowElement } from 'mdast-util-mdx';
import {
  $createParagraphNode,
  $getRoot,
  createEditor,
  ParagraphNode,
} from 'lexical';
import { LexicalAudioVisitor } from './LexicalAudioVisitor';
import { MdastJsxAudioVisitor } from './MdastAudioVisitor';
import { AudioNode } from './AudioNode';

jest.mock('./AudioEditor', () => ({ AudioEditor: () => null }));
jest.mock('@rapid-cmi5/ui', () => ({
  useTimeStampUUID: () => ({ generateId: () => 'generated-id' }),
}));

type ImportParams = Parameters<typeof MdastJsxAudioVisitor.visitNode>[0];
type ExportParams = Parameters<
  NonNullable<typeof LexicalAudioVisitor.visitLexicalNode>
>[0];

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
const importAudio = (mdastNode: MdxJsxFlowElement) => {
  let result: { src: string; captionSrc?: string } | undefined;
  createEditor({ nodes: [AudioNode] }).update(
    () => {
      const lexicalParent: ParagraphNode = $createParagraphNode();
      $getRoot().append(lexicalParent);
      MdastJsxAudioVisitor.visitNode({
        mdastNode,
        lexicalParent,
        // The visitor ignores actions, descriptors, metadata and the Markdown parent.
      } as unknown as ImportParams);
      const node = lexicalParent.getFirstChild<AudioNode>();
      result = node
        ? { src: node.getSrc(), captionSrc: node.getCaptionSrc() }
        : undefined;
    },
    { discrete: true },
  );
  return result;
};

/** Opens and saves the element, and returns the saved one without its id. */
const saveAudio = (mdastNode: MdxJsxFlowElement) => {
  const appendToParent = jest.fn();
  createEditor({ nodes: [AudioNode] }).update(
    () => {
      const lexicalParent: ParagraphNode = $createParagraphNode();
      MdastJsxAudioVisitor.visitNode({
        mdastNode,
        lexicalParent,
        // The visitor ignores actions, descriptors, metadata and the Markdown parent.
      } as unknown as ImportParams);
      LexicalAudioVisitor.visitLexicalNode?.({
        lexicalNode: lexicalParent.getFirstChildOrThrow<AudioNode>(),
        mdastParent: { type: 'root', children: [] },
        actions: { appendToParent },
        // This exporter needs no traversal, visitor chaining or component registration actions.
      } as unknown as ExportParams);
    },
    { discrete: true },
  );
  const saved = new DOMParser()
    .parseFromString(appendToParent.mock.calls[0][1].value, 'text/html')
    .querySelector('audio') as HTMLAudioElement;
  saved.removeAttribute('data-audio-id');
  return element(
    'audio',
    Object.fromEntries(
      Array.from(saved.attributes, ({ name, value }) => [name, value]),
    ),
  );
};

describe('saving audio with an inline transcript', () => {
  const track = element('track', { kind: 'captions', src: './demo.vtt' });

  it('keeps the transcript when a track names a file', () => {
    const saved = saveAudio(
      element(
        'audio',
        { src: './demo.mp3', 'data-caption-text': 'Hello & "welcome"' },
        [track],
      ),
    );
    expect(saved).toEqual(
      element('audio', {
        src: './demo.mp3',
        controls: 'true',
        'data-caption-text': 'Hello & "welcome"',
      }),
    );
    expect(saveAudio(saved)).toEqual(saved);
  });

  it('keeps the file that the audio element names itself', () => {
    const saved = saveAudio(
      element(
        'audio',
        {
          src: './demo.mp3',
          'data-caption-src': './own.vtt',
          'data-caption-text': 'Hello',
        },
        [track],
      ),
    );
    expect(saved).toEqual(
      element('audio', {
        src: './demo.mp3',
        controls: 'true',
        'data-caption-src': './own.vtt',
      }),
    );
  });
});

describe('MdastJsxAudioVisitor', () => {
  it('reads the file from the first source element that names one', () => {
    expect(
      importAudio(
        element('audio', { controls: 'true' }, [
          element('source', { type: 'audio/mp3' }),
          element('source', { src: './demo.mp3' }),
          element('source', { src: './other.mp3' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp3', captionSrc: undefined });
  });

  it('finds a source element that shares a line with fallback text', () => {
    expect(
      importAudio(
        element('audio', {}, [
          {
            type: 'paragraph',
            children: [
              element('source', { src: './demo.mp3' }),
              { type: 'text', value: 'Not supported.' },
            ],
          },
        ]),
      )?.src,
    ).toBe('./demo.mp3');
  });

  it('reads the caption file from a track element', () => {
    expect(
      importAudio(
        element('audio', { src: './demo.mp3' }, [
          element('track', { src: './demo.vtt' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp3', captionSrc: './demo.vtt' });
  });

  it.each(['data-caption-src', 'captions'])(
    'keeps the nested track across saves when %s is empty',
    (attribute) => {
      const source = element('audio', { src: './demo.mp3', [attribute]: '' }, [
        element('track', { kind: 'captions', src: './demo.vtt' }),
      ]);
      expect(importAudio(source)?.captionSrc).toBe('./demo.vtt');
      const saved = saveAudio(source);
      expect(saved.attributes).toContainEqual({
        type: 'mdxJsxAttribute',
        name: 'data-caption-src',
        value: './demo.vtt',
      });
      expect(saveAudio(saved)).toEqual(saved);
    },
  );

  it('skips a chapters track that comes before the captions', () => {
    expect(
      importAudio(
        element('audio', { src: './demo.mp3' }, [
          element('track', { kind: 'chapters', src: './chapters.vtt' }),
          element('track', { kind: 'captions', src: './captions.vtt' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp3', captionSrc: './captions.vtt' });
  });

  it.each(['Subtitles', 'CAPTIONS'])('accepts the track kind %s', (kind) => {
    expect(
      importAudio(
        element('audio', { src: './demo.mp3' }, [
          element('track', { kind, src: './demo.vtt' }),
        ]),
      )?.captionSrc,
    ).toBe('./demo.vtt');
  });

  it.each(['metadata', 'descriptions', ''])(
    'does not show a track of kind "%s" as captions',
    (kind) => {
      expect(
        importAudio(
          element('audio', { src: './demo.mp3' }, [
            element('track', { kind, src: './demo.vtt' }),
          ]),
        ),
      ).toEqual({ src: './demo.mp3', captionSrc: undefined });
    },
  );

  it('prefers the attributes of the element itself', () => {
    expect(
      importAudio(
        element(
          'audio',
          { src: './own.mp3', 'data-caption-src': './own.vtt' },
          [
            element('source', { src: './demo.mp3' }),
            element('track', { src: './demo.vtt' }),
          ],
        ),
      ),
    ).toEqual({ src: './own.mp3', captionSrc: './own.vtt' });
  });

  it('skips a source or track that is written as an expression', () => {
    expect(
      importAudio(
        element('audio', {}, [
          element('source', { src: expression }),
          element('source', { src: './demo.mp3' }),
          element('track', { src: expression }),
          element('track', { src: './demo.vtt' }),
        ]),
      ),
    ).toEqual({ src: './demo.mp3', captionSrc: './demo.vtt' });
  });

  it('adds nothing when the only source is an expression', () => {
    expect(
      importAudio(
        element('audio', {}, [element('source', { src: expression })]),
      ),
    ).toBeUndefined();
  });

  it('adds nothing when no file is named', () => {
    expect(importAudio(element('audio', { controls: 'true' }))).toBeUndefined();
  });
});
