import * as exclusive from './exclusiveSave';
import { pullRunningMessage } from './messages';
import { openReviewMessage } from '../git/pullMessages';

const unanswered = new Promise<never>(() => undefined);

describe('while a pull waits for decisions', () => {
  beforeEach(() => exclusive.setReviewOpen(true));
  afterEach(() => exclusive.setReviewOpen(false));
  const done = async () => 'done';

  it.each([
    ['a save', () => exclusive.runExclusiveSave(done)],
    ['a course deletion', () => exclusive.runCourseDeletion(done)],
    ['a reset', () => exclusive.runFilesChange(done)],
    [
      'a write in Course Files',
      async () => exclusive.assertFilesCanBeWritten(),
    ],
  ])('refuses %s', async (_name, work) => {
    await expect(work()).rejects.toThrow(openReviewMessage);
  });

  it('lets the author type, pull again and finish the review', async () => {
    expect(() => exclusive.assertCourseCanBeEdited()).not.toThrow();
    await expect(exclusive.runPull(done)).resolves.toBe('done');
    await expect(exclusive.runReviewStep(done)).resolves.toBe('done');
  });
});

it('lets saves go on while a pull waits for an upload that does not end', async () => {
  void exclusive.runUpload(() => unanswered);
  void exclusive.runPull(async () => undefined);
  await new Promise((resolve) => setTimeout(resolve));

  await expect(exclusive.runExclusiveSave(async () => 'saved')).resolves.toBe(
    'saved',
  );
});

it('lets the next page save when the window was closed during a pull', async () => {
  const open = async () => {
    let page: typeof exclusive | undefined;
    await jest.isolateModulesAsync(async () => {
      page = await import('./exclusiveSave');
    });
    if (!page) throw new Error('The page did not open');
    return page;
  };
  const closed = await open();
  void closed.runPull(() => unanswered);
  const save = (page: typeof exclusive) =>
    page.runExclusiveSave(async () => 'saved');
  await expect(save(closed)).rejects.toThrow(pullRunningMessage);

  await expect(save(await open())).resolves.toBe('saved');
});
