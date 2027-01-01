import { fireEvent, render, screen } from '@testing-library/react';
import type { SuggestedEdit } from '@rapid-cmi5/react-editor';
import { SuggestedEditCard } from './SuggestedEditCard';

// The shared UI barrel loads renderers that ship only as ES modules, which this
// project's Jest setup does not transform. The line comparison has its own spec.
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual(
    '../../../../../../packages/ui/src/lib/cmi5/mdx/plugins/diff-source/hiddenCharacters',
  ),
  aiPanelLayout: {},
  getChangedLines: (before: string, after: string) => [
    { before: before.split('\n'), after: after.split('\n') },
  ],
}));

const edit = (changes: Partial<SuggestedEdit> = {}): SuggestedEdit => ({
  kind: 'slide',
  id: 'one',
  suggestion: 'edit-1',
  place: { block: 0, lesson: 0, slide: 0 },
  slideKey: 'harbor',
  slideTitle: 'Harbor',
  before: 'Old',
  after: 'New',
  compared: { before: 'Old', after: 'New' },
  state: 'waiting',
  hasReplacedEarlier: false,
  canApply: true,
  isUnsaved: false,
  canUndo: false,
  apply: jest.fn(),
  undo: jest.fn(),
  close: jest.fn(),
  ...changes,
});
const buttons = () =>
  screen.queryAllByRole('button').map((button) => button.textContent);
const status = () => screen.getByRole('status');

it('says before the first edit what the assistant can do', () => {
  render(<SuggestedEditCard edit={null} />);
  expect(status().textContent).toBe(
    'The assistant suggests edits here. Commands that you always allow in Codex can still change files.',
  );
  expect(buttons()).toEqual([]);
});

it('says that only Apply uses the suggestion, until it was pressed', () => {
  const promise = 'This suggestion changes nothing until you press Apply.';
  const { rerender } = render(<SuggestedEditCard edit={edit()} />);
  expect(screen.queryByText(promise)).not.toBeNull();
  rerender(<SuggestedEditCard edit={edit({ state: 'applied' })} />);
  expect(screen.queryByText(promise)).toBeNull();
});

it.each([
  [{}, 'Your slide has not changed.', ['Apply', 'Decline']],
  [{ state: 'elsewhere' }, 'Open that slide', ['Decline']],
  [{ state: 'stale' }, 'This slide changed after', ['Close']],
  [
    { state: 'applied', isUnsaved: true, canUndo: true },
    'Applied to “Harbor”. Not saved yet.',
    ['Take back', 'Close'],
  ],
  [{ state: 'applied' }, 'Applied to “Harbor”.', ['Close']],
  [
    { problem: 'The project is closed.' },
    'The project is closed.',
    ['Apply', 'Decline'],
  ],
  [
    { hasReplacedEarlier: true, canApply: false },
    'The assistant replaced its earlier suggestion. For “Harbor”.',
    ['Apply', 'Decline'],
  ],
] as [Partial<SuggestedEdit>, string, string[]][])(
  'shows %j with its sentence and buttons',
  (changes, sentence, names) => {
    render(<SuggestedEditCard edit={edit(changes)} />);
    expect(status().textContent).toContain(sentence);
    expect(buttons()).toEqual(names);
  },
);

it('announces a new edit in the place that is already on the page', () => {
  const { rerender } = render(<SuggestedEditCard edit={null} />);
  const place = status();
  rerender(<SuggestedEditCard edit={edit()} />);
  expect(status()).toBe(place);
});

it('gives a new edit new buttons, and Apply only when it can be meant', () => {
  const { rerender } = render(<SuggestedEditCard edit={edit()} />);
  const button = (name: string) => screen.getByRole('button', { name });
  const earlier = button('Apply');
  rerender(<SuggestedEditCard edit={edit({ id: 'two', canApply: false })} />);
  // A press that began on the earlier button cannot become a click here.
  expect(button('Apply')).not.toBe(earlier);
  expect(button('Apply')).toHaveProperty('disabled', true);
  expect(button('Decline')).toHaveProperty('disabled', false);

  const waiting = button('Apply');
  rerender(<SuggestedEditCard edit={edit({ id: 'two' })} />);
  expect(button('Apply')).toBe(waiting);
  expect(waiting).toHaveProperty('disabled', false);
});

it.each([
  ['Apply', 'apply', {}],
  ['Decline', 'close', {}],
  ['Take back', 'undo', { state: 'applied', canUndo: true }],
] as const)(
  'moves the focus off %s, so that a held key presses no other button',
  (name, action, changes) => {
    const shown = edit(changes);
    render(<SuggestedEditCard edit={shown} />);
    const button = screen.getByRole('button', { name });
    button.focus();
    fireEvent.click(button);
    expect(shown[action]).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(status());
  },
);

it('shows the text as it is written, and names what cannot be seen', () => {
  const family = '\u{1F468}\u200D\u{1F469}';
  render(
    <SuggestedEditCard
      edit={edit({
        slideTitle: 'Har\u202Ebor',
        after: `<img src=x onerror=alert(1)>\npay\u200Bload \u2066${family}\r\n\tend`,
      })}
    />,
  );
  expect(status().textContent).toContain('Har[U+202E]bor');
  expect(document.querySelector('img')).toBeNull();
  const [, after] = Array.from(document.querySelectorAll('pre'));
  expect(after.textContent).toBe(
    `<img src=x onerror=alert(1)>\npay[U+200B]load [U+2066]${family}\n\tend`,
  );
});

it.each([
  '\u{FE00}',
  '\u{FE0F}',
  '\u{E0100}',
  '\u{34F}',
  '\u{115F}',
  '\u{1160}',
  '\u{3164}',
  '\u{FFA0}',
  '\u{17B4}',
  '\u{180B}',
  '\u{2800}',
  '\u{200D}',
])('marks the character %j, which has no picture of its own', (character) => {
  const code = character.codePointAt(0)?.toString(16).toUpperCase();
  render(<SuggestedEditCard edit={edit({ after: `pay${character}load` })} />);
  const [mark] = Array.from(document.querySelectorAll('mark'));
  expect(mark.textContent).toBe(`[U+${code?.padStart(4, '0')}]`);
});

it('tells a marked character from the same letters in the text', () => {
  const heart = '\u2764\uFE0F\u200D\u{1F525}';
  const after = `[U+200B] ${heart} \u2764\uFE0F\u200D \u2764\uFE0F\uFE0F`;
  render(<SuggestedEditCard edit={edit({ after })} />);
  const [, shown] = Array.from(document.querySelectorAll('pre'));
  expect(shown.textContent).toBe(
    `[U+200B] ${heart} \u2764\uFE0F[U+200D] \u2764\uFE0F[U+FE0F]`,
  );
  const marks = Array.from(shown.querySelectorAll('mark'));
  expect(marks.map((mark) => mark.textContent)).toEqual([
    '[U+200D]',
    '[U+FE0F]',
  ]);
});
