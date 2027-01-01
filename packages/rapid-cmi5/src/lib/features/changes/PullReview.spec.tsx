import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  type ComponentProps,
  type ContextType,
  type ReactNode,
  useContext,
} from 'react';
import { AuthorError } from '../../services/course/authorError';
import type {
  Decision,
  Question,
  ReviewState,
} from '../../services/git/pullReview';
import { GitContext } from '../../state/session/GitContext';
import { PullReview } from './PullReview';
import type { SlideComparison } from './SlideComparison';

// The comparison has a spec of its own, and its parser does not load here.
type SlideComparisonProps = ComponentProps<typeof SlideComparison>;
const mockComparison = jest.fn<null, [SlideComparisonProps]>(() => null);
jest.mock('./SlideComparison', () => ({
  SlideComparison: (props: SlideComparisonProps) => {
    mockComparison(props);
    return (
      <>
        {props.left.action}
        {props.right.action}
        {props.afterCards}
      </>
    );
  },
}));

type Git = ContextType<typeof GitContext>;
type Open = Extract<ReviewState, { status: 'open' | 'halfway' }>;

const commits = { base: 'base', mine: 'mine', theirs: 'theirs' };
const version = (path: string, text?: string) => ({
  kind: 'slide' as const,
  path,
  title: path,
  size: 7,
  text,
});
const slide: Question = {
  id: 'slide',
  kind: 'slide',
  title: 'Owls',
  course: 'Birds',
  lesson: 'Night',
  options: ['mine', 'theirs', 'both'],
  base: version('owls.md', 'base'),
  mine: version('owls.md', 'mine'),
  theirs: version('owls.md', 'theirs'),
  removed: { mine: [], theirs: [] },
  replaced: { mine: [], theirs: [] },
};
const lesson: Question = {
  ...slide,
  id: 'lesson',
  kind: 'lesson',
  title: 'Near, Far',
  lesson: undefined,
  options: ['mine', 'theirs'],
  base: null,
  mine: null,
  theirs: null,
  covers: { mine: ['near/a.md'], theirs: ['near/a.md', 'far/b.md'] },
  removed: {
    mine: [],
    theirs: [
      { kind: 'lesson', path: 'far', title: 'Far', lesson: 'Far' },
      {
        kind: 'slide',
        path: 'far/b.md',
        title: 'Bats',
        lesson: 'Far',
        change: 'edited',
      },
    ],
  },
};
const removal: Question = {
  ...slide,
  id: 'removal',
  kind: 'removal',
  title: 'Kites',
  options: ['mine', 'theirs'],
  mine: null,
  removed: {
    mine: [],
    theirs: [{ kind: 'slide', path: 'k.md', title: 'Kites', change: 'edited' }],
  },
};
const open: Open = {
  status: 'open',
  commits,
  items: [slide, lesson, removal],
  combined: [
    { ...version('x.md'), change: 'edited', side: 'theirs', title: 'Swans' },
  ],
  refusals: [],
  isReady: false,
  isCommitted: false,
};

let read: jest.Mock<Promise<ReviewState>, [readonly Decision[]]>;
let git: Pick<
  Git,
  | 'pullReview'
  | 'handleReadReview'
  | 'handleApplyReview'
  | 'handlePutBackReview'
  | 'handleEndReview'
  | 'readVersion'
  | 'currentGitConfig'
>;

const Provide = ({ children }: { children: ReactNode }) => (
  <GitContext.Provider value={{ ...useContext(GitContext), ...git }}>
    {children}
  </GitContext.Provider>
);
const show = async (state: ReviewState = open, isOff = false) => {
  git.pullReview = state;
  read.mockImplementation(async (decisions) =>
    state.status === 'open'
      ? {
          ...state,
          isReady:
            !state.refusals.length &&
            state.items.every(({ id }) =>
              decisions.some((decision) => decision.id === id),
            ),
        }
      : state,
  );
  let view = render(<div />);
  await act(async () => {
    view = render(
      <Provide>
        <PullReview isOff={isOff} />
      </Provide>,
    );
  });
  return view;
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const choose = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('radio', { name }));
  });
const decideAll = async () => {
  await click('Review 3 decisions');
  await choose(/^Keep both/);
  await click('Next');
  await choose(/^Use theirs/);
  await click('Next');
  await choose(/^Keep it removed/);
  await click('Next');
};

beforeEach(() => {
  localStorage.clear();
  mockComparison.mockClear();
  read = jest.fn();
  git = {
    pullReview: open,
    handleReadReview: read,
    handleApplyReview: jest.fn(async () => undefined),
    handlePutBackReview: jest.fn(async () => undefined),
    handleEndReview: jest.fn(async () => undefined),
    readVersion: jest.fn(async (_version, path) =>
      new TextEncoder().encode(path),
    ),
    currentGitConfig: {
      authorName: 'Author',
      authorEmail: 'author@example.com',
      remoteRepoUrl: '',
    },
  };
});

it('asks one question at a time and chooses nothing itself', async () => {
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Your files are as you left them. 0 of 3 decided.',
  );
  await click('Review 3 decisions');

  const heading = screen.getByRole('heading', { name: 'Owls' });
  expect(heading).toHaveFocus();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByText('Birds · Night')).toBeInTheDocument();
  const group = screen.getByRole('radiogroup', {
    name: 'Owls',
  });
  for (const radio of within(group).getAllByRole('radio'))
    expect(radio).not.toBeChecked();
  expect(button('Next')).toBeDisabled();
  expect(mockComparison.mock.lastCall?.[0]).toMatchObject({
    alternatives: true,
    left: { label: 'Your version', slide: { version: 'mine', text: 'mine' } },
    right: { label: "Teammate's version", slide: { version: 'theirs' } },
  });
  await click('View original');
  expect(
    mockComparison.mock.calls.find(
      ([props]) => props.left.label === 'Original',
    )?.[0].left,
  ).toMatchObject({
    label: 'Original',
    slide: { version: 'base' },
  });

  await choose(/^Keep mine/);
  expect(screen.getByRole('status')).toHaveTextContent('1 of 3 decided');
  await click('Next');
  expect(screen.getByRole('heading', { name: 'Near, Far' })).toHaveFocus();
  await click('Back');
  expect(screen.getByRole('radio', { name: /^Keep mine/ })).toBeChecked();
});

it('shows a changed lesson by its settings, and names the edits an answer replaces', async () => {
  const settings = (value: object) => ({
    ...version('near', JSON.stringify(value)),
    kind: 'lesson' as const,
  });
  await show({
    ...open,
    items: [
      {
        ...lesson,
        mine: settings({ auName: 'Near', teamSSOEnabled: false, ksats: [] }),
        theirs: settings({ auName: 'Near', promptClassId: 'night' }),
        covers: { mine: ['near', 'near/a.md'], theirs: ['near', 'near/a.md'] },
        removed: { mine: [], theirs: [] },
        replaced: {
          mine: [
            {
              kind: 'slide',
              path: 'near/a.md',
              title: 'Owls',
              lesson: 'Near',
              change: 'edited',
            },
          ],
          theirs: [],
        },
      },
    ],
  });
  await click('Review 1 decision');
  expect(
    screen.getByRole('region', { name: 'Your version' }),
  ).toHaveTextContent('Title: Near Team sign-in: false');
  expect(
    screen.getByRole('region', { name: "Teammate's version" }),
  ).toHaveTextContent('Title: Near Class Id: night');
  expect(screen.queryByRole('button', { name: 'near' })).toBeNull();
  expect(screen.getByRole('button', { name: 'near/a.md' })).toBeVisible();
  expect(
    screen.getByRole('radio', {
      name: 'Use theirs Replaces your edits of slide “Owls” of “Near”.',
    }),
  ).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Keep mine' })).toBeInTheDocument();
});

it('shows no settings that are the same on both sides', async () => {
  const same = { ...version('near', '{"auName":"Near"}'), title: 'Near' };
  await show({
    ...open,
    items: [{ ...lesson, base: same, mine: same, theirs: same }],
  });
  await click('Review 1 decision');
  expect(screen.queryByRole('region', { name: 'Your version' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'View original' })).toBeNull();
  expect(button('near/a.md')).toBeVisible();
});

it('names each lesson and slide that an answer removes', async () => {
  await show();
  await click('Review 3 decisions');
  expect(screen.queryByText(/Removes/)).toBeNull();
  await choose(/^Keep mine/);
  await click('Next');
  expect(
    screen.getByRole('radio', {
      name: "Keep mine Removes your teammate's lesson “Far”, slide “Bats” of “Far” (edited).",
    }),
  ).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Use theirs' })).toBeInTheDocument();
  await choose(/^Use theirs/);
  await click('Next');
  expect(
    screen.getByRole('radio', {
      name: "Keep it removed Removes your teammate's slide “Kites” (edited).",
    }),
  ).toBeInTheDocument();
});

it('opens both versions of each file of a lesson', async () => {
  await show({ ...open, items: [lesson] });
  await click('Review 1 decision');
  expect(git.readVersion).not.toHaveBeenCalled();
  await click('near/a.md');
  await waitFor(() => expect(mockComparison).toHaveBeenCalled());
  expect(git.readVersion).toHaveBeenCalledWith('mine', 'near/a.md');
  expect(git.readVersion).toHaveBeenCalledWith('theirs', 'near/a.md');
});

it('shows a picture by its size and says when a side has no file', async () => {
  const mine = { ...version('media/owl.bin'), kind: 'file' as const };
  await show({
    ...open,
    items: [{ ...slide, base: null, mine, theirs: null }],
  });
  await click('Review 1 decision');
  const own = screen.getByRole('region', { name: 'Your version' });
  expect(own).toHaveTextContent('7 bytes');
  expect(
    screen.getByRole('region', { name: "Teammate's version" }),
  ).toHaveTextContent('Not in this version');
});

it('keeps the decisions for later, and drops them with the pull', async () => {
  const { unmount } = await show();
  await click('Review 3 decisions');
  await choose(/^Keep mine/);
  await click('Finish later');
  expect(screen.getByRole('alert')).toHaveTextContent('1 of 3 decided');
  expect(button('Review 3 decisions')).toHaveFocus();
  unmount();

  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('1 of 3 decided');
  await click('Review 3 decisions');
  expect(
    screen.getByRole('heading', { name: 'Near, Far' }),
  ).toBeInTheDocument();
  await click('Finish later');
  await click('End the pull');
  expect(git.handleEndReview).not.toHaveBeenCalled();
  await click('Keep the review');
  expect(localStorage).toHaveLength(1);
  await click('End the pull');
  await click('End the pull');
  expect(git.handleEndReview).toHaveBeenCalledTimes(1);
  expect(localStorage).toHaveLength(0);
});

it('applies once, and only what the final review shows', async () => {
  await show();
  await decideAll();
  expect(button('Apply decisions')).toHaveClass('MuiButton-contained');
  expect(button('Back')).toHaveClass('MuiButton-outlined');
  const decisions = screen.getByRole('list', { name: 'Your decisions' });
  expect(
    within(decisions)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Owls: Keep bothChange',
    'Near, Far: Use theirsChange',
    'Kites: Keep it removedChange',
  ]);
  expect(
    screen.getByRole('list', { name: 'Combined without a question' }),
  ).toHaveTextContent('Swans: edited by a teammate');
  expect(
    screen.getByText(
      'Apply also makes the commit. Pushing it stays a step of its own.',
    ),
  ).toBeInTheDocument();
  await click('Change Owls');
  await choose(/^Use theirs/);
  await click('Next');
  await click('Next');
  await click('Next');

  await act(async () => {
    const apply = button('Apply decisions');
    fireEvent.click(apply);
    fireEvent.click(apply);
  });

  expect(jest.mocked(git.handleApplyReview).mock.calls).toEqual([
    [
      {
        commits,
        decisions: expect.arrayContaining([
          { id: 'slide', choice: 'theirs' },
          { id: 'lesson', choice: 'theirs' },
          { id: 'removal', choice: 'mine' },
        ]),
        author: { name: 'Author', email: 'author@example.com' },
      },
    ],
  ]);
  expect(localStorage).toHaveLength(0);
});

it('waits with Apply until the versions were read with every answer', async () => {
  await show({ ...open, items: [slide] });
  let answer: (state: ReviewState) => void = () => undefined;
  read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await click('Review 1 decision');
  await choose(/^Keep mine/);
  await click('Next');
  expect(button('Apply decisions')).toBeDisabled();
  await act(async () => answer({ ...open, items: [slide], isReady: true }));
  expect(button('Apply decisions')).toBeEnabled();
});

it('keeps Apply on and focused while the same pull is read again', async () => {
  const view = await show();
  await decideAll();
  act(() => button('Apply decisions').focus());

  let finish: (state: ReviewState) => void = () => undefined;
  let fail: (reason: Error) => void = () => undefined;
  read.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
  );
  const readAgain = () => {
    git.pullReview = { ...open };
    view.rerender(
      <Provide>
        <PullReview isOff={false} />
      </Provide>,
    );
  };
  readAgain();
  expect(button('Apply decisions')).toBeEnabled();
  expect(button('Apply decisions')).toHaveFocus();
  await act(async () => finish({ ...open, isReady: true }));
  expect(button('Apply decisions')).toHaveFocus();

  // A pull that can no longer be read is not applied.
  readAgain();
  await act(async () => fail(new Error('The project cannot be read.')));
  expect(screen.getByText('The project cannot be read.')).toBeVisible();
  expect(button('Apply decisions')).toBeDisabled();
});

it('counts only the questions that exist after another answer', async () => {
  await show();
  await decideAll();
  read.mockResolvedValue({ ...open, items: [slide, lesson] });
  await click('Change Owls');
  await choose(/^Keep mine/);
  expect(screen.getByRole('status')).toHaveTextContent('2 of 2 decided');
});

it('offers no Apply for a result that the check refuses', async () => {
  const message = 'The slide “Owls” would lose its text.';
  await show({ ...open, items: [], refusals: [message] });
  await click('Review the result');
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(button('Apply decisions')).toBeDisabled();
  expect(button('End the pull')).toBeEnabled();
});

it('asks for a name when the project has none', async () => {
  git.currentGitConfig = {
    authorName: '',
    authorEmail: '',
    remoteRepoUrl: '',
  };
  await show({ ...open, items: [] });
  await click('Review the result');
  expect(button('Apply decisions')).toBeDisabled();
  const name = screen.getByRole('textbox', { name: 'Author Name' });
  fireEvent.change(name, { target: { value: 'New' } });
  const email = screen.getByRole('textbox', { name: 'Email' });
  fireEvent.change(email, { target: { value: 'new@example.com' } });
  await click('Apply decisions');
  expect(git.handleApplyReview).toHaveBeenCalledWith(
    expect.objectContaining({
      author: { name: 'New', email: 'new@example.com' },
    }),
  );
});

it('keeps the decisions and says why when they were not applied', async () => {
  await show({ ...open, items: [] });
  jest
    .mocked(git.handleApplyReview)
    .mockRejectedValue(new AuthorError('Nothing was applied.'));
  localStorage.setItem('rapid-review mine theirs', '[]');
  await click('Review the result');
  await click('Apply decisions');
  expect(screen.getByRole('alert')).toHaveTextContent('Nothing was applied.');
  expect(localStorage).toHaveLength(1);
  expect(button('Apply decisions')).toBeEnabled();
});

it.each<[string, ReviewState, string, string[]]>([
  [
    'files are half written',
    { ...open, status: 'halfway' },
    'Some files already hold the result',
    ['Apply again', 'Go back to my version'],
  ],
  [
    'only the index is behind',
    { ...open, status: 'halfway', isCommitted: true },
    'The commit is made',
    ['Apply again'],
  ],
  [
    'another program made commits',
    { status: 'outdated', isHalfway: false, commits },
    'The project has other commits now',
    ['Close the review'],
  ],
  [
    'another program made commits during Apply',
    { status: 'outdated', isHalfway: true, commits },
    'Go back to the files of the last commit',
    ['Go back to the last commit'],
  ],
  [
    'the note cannot be read',
    { status: 'unreadable', reason: 'note' },
    'its note cannot be read',
    ['End the pull'],
  ],
  [
    'the commit of the teammate is gone',
    { status: 'unreadable', reason: 'commits', isHalfway: false },
    "The teammate's version can't be read any more. End the pull",
    ['End the pull'],
  ],
  [
    'the commit of the teammate is gone during Apply',
    { status: 'unreadable', reason: 'commits', isHalfway: true },
    'some files were written already',
    ['Go back to my version'],
  ],
])('says what to do when %s', async (_name, state, text, names) => {
  await show(state);
  expect(screen.getByRole('alert')).toHaveTextContent(text);
  const buttons = screen.getAllByRole('button');
  expect(buttons.map(({ textContent }) => textContent)).toEqual(names);
});

it('shows both titles of a slide when they differ', async () => {
  const theirs = { ...version('owls.md', 'mine'), title: 'Night owls' };
  await show({ ...open, items: [{ ...slide, theirs }] });
  await click('Review 1 decision');
  expect(mockComparison.mock.lastCall?.[0]).toMatchObject({
    left: { label: 'Your version: owls.md' },
    right: { label: "Teammate's version: Night owls" },
  });
});

it('asks for the email again when the stored one cannot be used', async () => {
  git.currentGitConfig = {
    authorName: 'Me',
    authorEmail: 'me@example',
    remoteRepoUrl: '',
  };
  await show({ ...open, items: [] });
  await click('Review the result');
  const email = screen.getByRole('textbox', { name: 'Email' });
  await click('Apply decisions');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Enter an email address such as name@example.com.',
  );
  expect(git.handleApplyReview).not.toHaveBeenCalled();
  fireEvent.change(email, { target: { value: 'me@example.com' } });
  await click('Apply decisions');
  expect(git.handleApplyReview).toHaveBeenCalledWith(
    expect.objectContaining({
      author: { name: 'Me', email: 'me@example.com' },
    }),
  );
});

it('finishes a committed review without asking for an author', async () => {
  git.currentGitConfig = {
    authorName: '',
    authorEmail: 'me@example',
    remoteRepoUrl: '',
  };
  await show({ ...open, status: 'halfway', isCommitted: true });
  await click('Apply again');
  expect(screen.queryByText(/Enter an email address/)).toBeNull();
  expect(git.handleApplyReview).toHaveBeenCalledWith(
    expect.objectContaining({ commits }),
  );
});

it('asks for the name again when Apply goes on after a restart', async () => {
  git.currentGitConfig = { authorName: '', authorEmail: '', remoteRepoUrl: '' };
  await show({ ...open, status: 'halfway' });
  expect(button('Apply again')).toBeDisabled();
  expect(button('Go back to my version')).toBeEnabled();
  for (const [label, value] of [
    ['Author Name', ' Me '],
    ['Email', 'me@example.com'],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await click('Apply again');
  expect(git.handleApplyReview).toHaveBeenCalledWith(
    expect.objectContaining({
      author: { name: 'Me', email: 'me@example.com' },
    }),
  );
});

it('takes a name that the project got during the review', async () => {
  const author = git.currentGitConfig;
  git.currentGitConfig = { authorName: '', authorEmail: '', remoteRepoUrl: '' };
  const { rerender } = await show({ ...open, items: [] });
  await click('Review the result');
  expect(button('Apply decisions')).toBeDisabled();
  git.currentGitConfig = author;
  await act(async () => {
    rerender(
      <Provide>
        <PullReview isOff={false} />
      </Provide>,
    );
  });
  expect(button('Apply decisions')).toBeEnabled();
});

it('drops the stored decisions of a review that is over', async () => {
  localStorage.setItem('rapid-review mine theirs', '[]');
  await show({ status: 'outdated', isHalfway: false, commits });
  await click('Close the review');
  expect(localStorage).toHaveLength(0);
});

it('can be read but not changed while another tab has the project', async () => {
  await show(open, true);
  expect(button('Review 3 decisions')).toBeDisabled();
  expect(button('End the pull')).toBeDisabled();
});
