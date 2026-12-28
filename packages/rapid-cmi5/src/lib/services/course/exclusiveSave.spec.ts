import * as exclusive from './exclusiveSave';
import { pullRunningMessage } from './messages';

const unanswered = new Promise<never>(() => undefined);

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
