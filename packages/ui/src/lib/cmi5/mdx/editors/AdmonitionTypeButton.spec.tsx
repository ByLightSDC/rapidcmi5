import type { DirectiveEditorProps } from '@mdxeditor/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  edit,
  editor,
  getLexicalEditor,
  openSlide,
  setUpEditor,
  withSlide,
} from '../../../bugCases/editorHarness.spec.helper';
import { AdmonitionTypeButton } from './AdmonitionTypeButton';

// The harness brings the real editor. These stand in for it only where the
// button is drawn alone.
let mockCells = { isPlayback: false, readOnly: false };
jest.mock('@mdxeditor/editor', () => ({
  Cell: jest.fn(),
  useCellValues: () => [mockCells.isPlayback, mockCells.readOnly, null],
  useMdastNodeUpdater: jest.fn(),
}));

setUpEditor({ plugins: ['directives', 'thematicBreak', 'codeBlock'] });

type Slide = Awaited<ReturnType<typeof openSlide>>;

const click = (element: Element) =>
  editor.act(async () => {
    fireEvent.click(element);
  });

/** Opens the list of the first callout that has the type. */
async function openList(type: string) {
  const [button] = screen.getAllByLabelText(`Callout type: ${type}`);
  await click(button);
}

async function choose(from: string, to: string) {
  await openList(from);
  await click(screen.getByRole('menuitem', { name: to }));
}

const press = (
  slide: Slide,
  command: typeof editor.UNDO_COMMAND | typeof editor.REDO_COMMAND,
) =>
  editor.act(async () => {
    getLexicalEditor(
      slide.container.querySelector('[contenteditable=true]'),
    ).dispatchCommand(command, undefined);
  });

const attributes =
  '{#pier .wide title="A **bold** pier" collapse="closed" backgroundColor="#ffeecc" contentWidth="small" data-note="keep"}';

it.each([
  ['every attribute', `:::tip${attributes}\nBody *text*\n:::`],
  ['a missing title', ':::tip\nBody\n:::'],
  ['an empty title', ':::tip{title}\nBody\n:::'],
  ['the title in brackets', ':::tip[Lake]\nBody\n:::'],
  ['an unknown block', ':::tip{title="Lake"}\n::nope{size="3"}\n\nBody\n:::'],
  ['an expression', ':::tip{title="Lake"}\nBody {lake.depth} now\n:::'],
  [
    'another callout',
    '::::tip{title="Lake"}\n:::warning{title="Deep"}\nCold\n:::\n::::',
  ],
])('changes only the type word of a callout with %s', async (_, block) => {
  const before = `Intro\n\n${block}\n\n:::tip{title="Next"}\nStays\n:::`;
  await withSlide(before, async (slide) => {
    expect(slide.getMarkdown()).toBe(before);
    await choose('Tip', 'Danger');
    expect(slide.getMarkdown()).toBe(before.replace(':tip', ':danger'));

    await press(slide, editor.UNDO_COMMAND);
    expect(slide.getMarkdown()).toBe(before);
    screen.getAllByLabelText('Callout type: Tip');
    await press(slide, editor.REDO_COMMAND);
    expect(slide.getMarkdown()).toBe(before.replace(':tip', ':danger'));
    screen.getByLabelText('Callout type: Danger');
  });
});

it('changes the inner one of two callouts', async () => {
  const slideWith = (inner: string) =>
    `::::tip{title="Lake"}\n:::${inner}{title="Deep"}\nCold\n:::\n::::`;
  await withSlide(slideWith('warning'), async (slide) => {
    await choose('Warning', 'Note');
    expect(slide.getMarkdown()).toBe(slideWith('note'));
  });
});

it('writes nothing for the same type or a closed list', async () => {
  await withSlide(':::tip{title="Lake"}\nBody\n:::', async (slide) => {
    const slideEditor = getLexicalEditor(
      slide.container.querySelector('[contenteditable=true]'),
    );
    const before = slideEditor.getEditorState();
    await choose('Tip', 'Tip');
    await openList('Tip');
    await editor.act(async () => {
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    });
    expect(slideEditor.getEditorState()).toBe(before);
  });
});

it('writes nothing when the block went away while the list was open', async () => {
  await withSlide('Intro\n\n:::tip\nBody\n:::', async (slide) => {
    await openList('Tip');
    const item = screen.getByRole('menuitem', { name: 'Danger' });
    const slideText = slide.container.querySelector('[contenteditable=true]');
    await edit(slideText, () => editor.$getRoot().getChildAtIndex(1)?.remove());
    await click(item);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(slide.getMarkdown()).toBe('Intro');
  });
});

it('lists the 12 types and marks the current one', async () => {
  await withSlide(':::tip\nBody\n:::', async () => {
    await openList('Tip');
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(12);
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      'Note',
      'Info',
      'Abstract',
      'Tip',
      'Question',
      'Success',
      'Warning',
      'Failure',
      'Danger',
      'Bug',
      'Example',
      'Quote',
    ]);
    expect(
      items.filter((item) => item.classList.contains('Mui-selected')),
    ).toEqual([screen.getByRole('menuitem', { name: 'Tip' })]);
    expect(screen.getAllByRole('menuitem', { current: true })).toEqual([
      screen.getByRole('menuitem', { name: 'Tip' }),
    ]);
  });
});

it.each([
  { isPlayback: false, readOnly: false, count: 1 },
  { isPlayback: true, readOnly: false, count: 0 },
  { isPlayback: false, readOnly: true, count: 0 },
])(
  'shows $count buttons when playback is $isPlayback and read only is $readOnly',
  ({ count, ...cells }) => {
    mockCells = cells;
    const props = {
      mdastNode: { type: 'containerDirective', name: 'tip', children: [] },
    } as unknown as DirectiveEditorProps;
    render(<AdmonitionTypeButton {...props} />);
    expect(screen.queryAllByRole('button')).toHaveLength(count);
  },
);
