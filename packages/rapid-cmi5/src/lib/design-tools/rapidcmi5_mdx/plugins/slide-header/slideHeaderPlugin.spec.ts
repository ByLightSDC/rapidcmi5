import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';

import { loadEditor } from '../../../../bugCases/editorBundle.spec.helper';
import type * as SlideHeader from './slideHeaderPlugin';

// Jest replaces the real MDXEditor with a mock, so the header comes in a bundle.
const {
  $createFrontmatterNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $insertNodes,
  $isFrontmatterNode,
  $isRangeSelection,
  createEditor,
  FrontmatterNode,
  keepHeaderFirst,
} = loadEditor<typeof Lexical & typeof Editor & typeof SlideHeader>(`
  export * from 'lexical';
  export {
    $createFrontmatterNode, $isFrontmatterNode, FrontmatterNode
  } from '@mdxeditor/editor';
  export { keepHeaderFirst } from
    '../design-tools/rapidcmi5_mdx/plugins/slide-header/slideHeaderPlugin';
`);

let editor: Lexical.LexicalEditor;
let isLoading: boolean;
let release: () => void;

const $line = (text: string) =>
  $createParagraphNode().append($createTextNode(text));

function change(apply: () => void) {
  editor.update(apply, { discrete: true });
}

const load = (...lines: string[]) =>
  change(() => {
    $getRoot()
      .clear()
      .append($createFrontmatterNode('title: Trip'), ...lines.map($line));
  });

/** Gives the header as its YAML and every other block as its text. */
const blocks = () =>
  editor.read(() =>
    $getRoot()
      .getChildren()
      .map((node) =>
        $isFrontmatterNode(node) ? node.getYaml() : node.getTextContent(),
      ),
  );

const caret = () =>
  editor.read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return undefined;
    return [selection.anchor, selection.focus].map((point) => [
      point.getNode().getTextContent(),
      point.offset,
    ]);
  });

// Lexical scrolls a collapsed caret into view, but jsdom has no layout.
beforeAll(() => {
  Range.prototype.getBoundingClientRect = () =>
    document.body.getBoundingClientRect();
});

beforeEach(() => {
  document.body.innerHTML = '<div contenteditable="true" tabindex="0"></div>';
  editor = createEditor({
    nodes: [FrontmatterNode],
    onError: (error) => {
      throw error;
    },
  });
  editor.setRootElement(document.querySelector('div'));
  isLoading = false;
  release = keepHeaderFirst(editor, () => isLoading);
  load('Intro', 'Outro');
});

afterEach(() => release());

it('moves a caret before the header to the first text', async () => {
  change(() => $getRoot().select(0, 0));
  await Promise.resolve();
  expect(caret()).toEqual([
    ['Intro', 0],
    ['Intro', 0],
  ]);
});

it('takes the header out of a selection of the whole slide', async () => {
  change(() => $getRoot().select(0, 3));
  await Promise.resolve();
  expect(caret()?.[0]).toEqual(['Intro', 0]);
  expect(blocks()).toEqual(['title: Trip', 'Intro', 'Outro']);
});

it('moves a caret that a restored state holds before the header', async () => {
  release();
  change(() => $getRoot().select(0, 0));
  const state = editor.getEditorState();
  release = keepHeaderFirst(editor, () => isLoading);
  load('Other');

  editor.setEditorState(state);
  await Promise.resolve();
  expect(caret()?.[0]).toEqual(['Intro', 0]);
});

it('puts what a command inserts before the header behind it', () => {
  change(() => {
    $getRoot().select(0, 0);
    $insertNodes([$line('Bay'), $line('Cape')]);
  });
  expect(blocks()).toEqual(['title: Trip', 'Bay', 'Cape', 'Intro', 'Outro']);
});

it('keeps the header when a command removes the whole slide', () => {
  change(() => {
    $getRoot().clear().select();
  });
  expect(blocks()).toEqual(['title: Trip', '']);

  change(() => $getSelection()?.insertText('Top'));
  expect(blocks()).toEqual(['title: Trip', 'Top']);
});

it('lets another text come without a header', () => {
  isLoading = true;
  change(() => {
    $getRoot().clear().append($line('Other'));
  });
  isLoading = false;
  change(() => {
    $getRoot().append($line('End'));
  });
  expect(blocks()).toEqual(['Other', 'End']);
});

it('gives a slide with only a header a line to write in', () => {
  load();
  expect(blocks()).toEqual(['title: Trip', '']);
});
