import { renderHook } from '@testing-library/react';
import { ApiProviders } from '@rapid-cmi5/ui';
import { GitFS } from '../../services/storage/fileSystem';
import { fsType } from '../store/repoManagerReducer';
import { usePublishActions } from './usePublishActions';

const mockState = {
  repoManager: {
    currentBranch: 'main',
    fileState: { selectedCourse: { basePath: 'course' } },
  },
  courseBuilder: { courseData: {}, fileChanges: 0 },
};
jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useSelector: (select: (state: typeof mockState) => unknown) =>
    select(mockState),
}));
jest.mock('./GitContext', () => ({
  getRepoAccess: (repo: unknown) => repo,
}));

const originalIpc = window.ipc;
const originalFetch = window.fetch;
afterEach(() => {
  window.ipc = originalIpc;
  window.fetch = originalFetch;
});

it.each([
  'same package',
  'a symbolic link to a slide',
  'closed form',
  'slide edited on disk',
  'course',
  'project',
  'destination',
  'file',
  'sign in',
  'no match',
  'sign out during save',
  'switch account between links',
])('retries lab links after a lost response with %s', async (change) => {
  const signingOut = change === 'sign out during save';
  const switching = change === 'switch account between links';
  const lessons =
    signingOut || switching ? ['Unit', 'Extra', 'Last'] : ['Unit', 'Extra'];
  const noMatch = change === 'no match';
  let person = 'first';
  const fs = new GitFS(true);
  const saved = {
    success: true,
    filePath: '/downloads/package.zip',
    warnings: [],
    courseData: {
      courseId: 'https://example.com/course',
      blocks: [
        {
          blockName: 'Block',
          aus: lessons.map((auName) => ({
            auName,
            slides: [{ content: 'Start' }],
            ...(noMatch && auName === 'Extra'
              ? { rangeosScenarioName: auName }
              : { rangeosScenarioUUID: auName }),
          })),
        },
      ],
    },
  };
  const build = jest.fn().mockResolvedValue(saved);
  const disk = JSON.parse(JSON.stringify(saved));
  const linkedSlide = change === 'a symbolic link to a slide';
  if (linkedSlide) {
    // The desktop builder follows the link but the editor omits its text.
    disk.courseData.blocks[0].aus[0].slides[0].content = '';
  }
  fs.readCourseWithoutMedia = jest.fn(async () =>
    JSON.parse(JSON.stringify(disk)),
  );
  window.ipc = { cmi5Build: build, testInPlayer: jest.fn() };
  const writes: string[] = [];
  const links = new Set<string>();
  Object.assign(window, {
    fetch: async (url: string, init: { method: string; body?: string }) => {
      let status = 200;
      if (url.includes('/auMapping')) {
        if (init.method === 'GET') {
          if (
            !links.has(
              decodeURIComponent(decodeURIComponent(url)).split('/').pop() ??
                '',
            )
          )
            status = 404;
        } else {
          const name = JSON.parse(init.body ?? '{}').scenarios[0];
          writes.push(init.method + ' ' + name);
          links.add(name.toLowerCase());
          if (switching && writes.length === 1) {
            person = 'second';
            rerender();
          }
          if (writes.length === 2) throw new Error('Connection closed');
        }
      }
      return {
        status,
        headers: { get: () => 'application/json' },
        json: async () => ({ data: [], totalCount: 1 }),
      };
    },
  });
  let rangeUrl = 'https://range.example.com';
  let repoName = 'first';
  const { result, rerender } = renderHook(
    () =>
      usePublishActions(fs, {
        fileSystemType: fsType.localFileSystem,
        repoName,
      }),
    {
      wrapper: ({ children }) => (
        <ApiProviders
          rangeUrl={rangeUrl}
          quizBankUrl={rangeUrl}
          codeRunnerUrl={rangeUrl}
          token={person}
        >
          {children}
        </ApiProviders>
      ),
    },
  );
  const publish = () =>
    result.current.handleDownloadCmi5Zip(
      { zipName: 'package' },
      undefined,
      async () => true,
    );
  if (signingOut || switching) {
    const saving = publish();
    if (signingOut) {
      person = '';
      rerender();
    }
    await expect(saving).rejects.toThrow(
      [
        'The package was saved, but the lab links were not finished.',
        signingOut ? 'Linked: None' : 'Linked: Unit',
        signingOut
          ? 'Not linked: Unit, Extra, Last'
          : 'Not linked: Extra, Last',
      ].join('\n'),
    );
    expect(writes).toEqual(signingOut ? [] : ['POST Unit']);
    return;
  }
  await expect(publish()).rejects.toThrow(
    /Linked: Unit[\s\S]*Not linked: Extra/,
  );
  if (noMatch) {
    expect(writes).toEqual(['POST Unit']);
    return;
  }
  if (change === 'closed form') result.current.clearExport();
  if (change === 'slide edited on disk')
    disk.courseData.blocks[0].aus[0].slides[0].content = 'Changed';
  if (change === 'sign in') person = 'second';
  if (change === 'course') mockState.courseBuilder.courseData = {};
  if (change === 'project') repoName = 'second';
  if (change === 'destination') rangeUrl = 'https://second.example.com';
  if (change === 'file') mockState.courseBuilder.fileChanges++;
  rerender();
  const retryOnly = change === 'same package' || linkedSlide;
  await expect(publish()).resolves.toEqual(
    retryOnly ? 'linked' : { filePath: saved.filePath },
  );
  expect(writes).toEqual([
    'POST Unit',
    'POST Extra',
    ...(retryOnly ? [] : ['PUT Unit']),
    'PUT Extra',
  ]);
  expect(build).toHaveBeenCalledTimes(retryOnly ? 1 : 2);
});
