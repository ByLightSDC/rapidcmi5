import {
  applyFailure,
  notPutBackMessage,
  notStagedMessage,
  pullFailure,
} from './pullMessages';
import type { ApplyOutcome } from './pullReview';

it('names the way through Source Control when the review cannot compare', () => {
  expect(
    pullFailure({ status: 'refused', reason: 'cannotReview' }, false),
  ).toMatch(
    /nothing was pulled.*"Resolve conflicts in Source Control" checked/,
  );
});

it('does not name a pull to end that was never started', () => {
  const messages = [
    'The slide "Owls" would be lost. End the pull to keep everything as it was.',
  ];
  const text = pullFailure(
    { status: 'refused', reason: 'check', messages },
    false,
  );
  expect(text).toContain('The slide "Owls" would be lost.');
  expect(text).toContain('Resolve conflicts in Source Control');
  expect(text).not.toContain('End the pull');
});

it.each<[string, ApplyOutcome, RegExp]>([
  [
    'files that changed since the pull',
    { status: 'refused', reason: 'changedFiles', files: ['a.md'] },
    /a\.md.*Nothing was applied/,
  ],
  [
    'files that are in the way',
    { status: 'refused', reason: 'filesInTheWay', files: ['a.md'] },
    /not in Git.*a\.md.*Nothing was applied/,
  ],
  [
    'versions that cannot be read',
    { status: 'refused', reason: 'unreadable' },
    /nothing was applied.*end the pull and pull again/,
  ],
])('names %s and what to do', (_name, outcome, text) => {
  expect(applyFailure(outcome, false)).toMatch(text);
});

it.each<[string, ApplyOutcome, RegExp]>([
  ['a file', { status: 'halfway', files: ['a.md'] }, /a\.md/],
  [
    'the branch',
    { status: 'halfway', commit: { status: 'refused', reason: 'otherBranch' } },
    /another branch/,
  ],
])(
  'never says that nothing changed when %s stopped Apply halfway',
  (_name, outcome, text) => {
    const message = applyFailure(outcome, true);
    expect(message).toMatch(/^Your decisions were not applied to the end\./);
    expect(message).toMatch(text);
    expect(message).not.toMatch(/nothing was (changed|applied)/i);
  },
);

it('names every file that is left to do, also when there are many', () => {
  const files = Array.from({ length: 12 }, (_, i) => `slide-${i}.md`);
  for (const message of [notStagedMessage(files), notPutBackMessage(files)])
    for (const file of files) expect(message).toContain(file);
});

it('says to stage the files that the index does not have yet', () => {
  expect(notStagedMessage(['new.md'])).toMatch(
    /Stage these files in Source Control.*new\.md/,
  );
});
