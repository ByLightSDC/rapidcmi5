import { CourseAU, CourseData } from '@rapid-cmi5/cmi5-build-common';
import { act, renderHook } from '@testing-library/react';
import { createFsFromVolume, Volume } from 'memfs';
import JSZip from 'jszip';
import YAML from 'yaml';

import { GitFS } from '../../../../../services/storage/fileSystem';
import { fsType } from '../../../../../services/storage/repository';
import { useLaunchInPlayer } from './useLaunchInPlayer';

const mockFs = new GitFS();
jest.mock('../../../../../services/storage/gitFsInstance', () => ({
  getFsInstance: () => mockFs,
}));
jest.mock('@rapid-cmi5/ui', () => ({
  debugLog: jest.fn(),
  debugLogError: jest.fn(),
  useRangeApi: () => ({ isRangeEnabled: false }),
}));

it.each([
  ['recorded', 'recorded/start.md', false, 'all'],
  ['group/recorded', 'recorded/start.md', false, 'all'],
  ['recorded', 'recorded/unit/start.md', false, 'all'],
  ['renamed', 'recorded/unit/start.md', false, 'all'],
  ['recorded', 'unit/start.md', false, 'all'],
  ['recorded', 'unit/start.md', true, 'all'],
  ['recorded', 'unit/start.md', true, 'some'],
  ['recorded', 'unit/start.md', true, 'none'],
])(
  'uploads the course in %s with the slide path %s (root file present %s, %s slide files)',
  async (folder, filepath, rootFile, present) => {
    const flat = filepath === 'recorded/start.md';
    const dirPath = flat ? 'recorded' : 'recorded/unit';
    const start = flat ? 'start.md' : 'unit/start.md';
    const lesson: CourseAU = {
      auName: 'Unit',
      dirPath,
      slides: [{ slideTitle: 'Start', filepath, content: '# Saved' }],
    };
    if (present !== 'all')
      lesson.slides.push({
        slideTitle: 'End',
        filepath: 'unit/end.md',
        content: '# End',
      });
    const course: CourseData = {
      courseTitle: 'Course',
      courseId: 'https://example.com/course',
      blocks: [{ blockName: 'Block', aus: [lesson] }],
    };

    const project = `/inBrowser/atlas/${folder}`;
    mockFs.fs = createFsFromVolume(
      Volume.fromJSON({
        ...(rootFile && { [`${project}/start.md`]: '# Root' }),
        [`${project}/RC5.yaml`]: YAML.stringify(course),
        ...(present !== 'none' && { [`${project}/${start}`]: '# Start' }),
      }),
    );
    const uploads: URL[] = [];
    const packages: JSZip[] = [];
    const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    const fetchPlayer = async (
      address: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Pick<Response, 'ok' | 'arrayBuffer' | 'json'>> => {
      const url = new URL(String(address));
      if (url.pathname === '/upload-lesson-zip') {
        uploads.push(url);
        if (!(init?.body instanceof Blob)) throw new Error('Missing package');
        packages.push(await JSZip.loadAsync(init.body));
      }
      return {
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(0),
        json: async () => ({ success: true }),
      };
    };
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: fetchPlayer,
    });
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    const onSuccess = jest.fn();

    try {
      const { result } = renderHook(() => useLaunchInPlayer());
      await act(() =>
        result.current.launch({
          currentLesson: lesson,
          blockName: 'Block',
          hasIpc: false,
          playerUrl: 'http://localhost/',
          rebuildPlayerZip: false,
          repoAccessObject: {
            repoName: 'atlas',
            fileSystemType: fsType.inBrowser,
          },
          currentCourse: { basePath: folder, courseData: course },
          useRealLaunchLink: false,
          lmsApiBase: '',
          lmsCourseId: '',
          lmsToken: '',
          resolvedActorName: '',
          actorHomePage: '',
          returnUrl: '',
          currentAuIndex: 0,
          selectedScenario: null,
          onSuccess,
        }),
      );

      expect(result.current.error).toBeNull();
      expect(onSuccess).toHaveBeenCalledTimes(1);
      const root = `compiled_course/blocks/${folder === 'renamed' ? 'recorded' : folder}`;
      expect(
        uploads.map((url) => Object.fromEntries(url.searchParams)),
      ).toEqual([
        {
          lessonDirPath: `compiled_course/blocks/${dirPath}`,
          courseDirPath: root,
        },
      ]);
      expect(await packages[0].file(`${root}/RC5.yaml`)?.async('string')).toBe(
        YAML.stringify(course),
      );
      expect(await packages[0].file(`${root}/${start}`)?.async('string')).toBe(
        present === 'none' ? undefined : '# Start',
      );
      const config = await packages[0]
        .file(`compiled_course/blocks/${dirPath}/config.json`)
        ?.async('string');
      expect(JSON.parse(config ?? '{}').slides[0].content).toBe(
        present === 'none' ? '# Saved' : '# Start',
      );
    } finally {
      if (originalFetch)
        Object.defineProperty(globalThis, 'fetch', originalFetch);
      else Reflect.deleteProperty(globalThis, 'fetch');
      open.mockRestore();
    }
  },
);

describe('a course without a usual id', () => {
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const lesson: CourseAU = { auName: 'Unit', dirPath: 'c/unit', slides: [] };
  const course = {
    courseTitle: 'Course',
    blocks: [{ blockName: 'Block', aus: [lesson] }],
  };
  const onSuccess = jest.fn();
  let packages: JSZip[];
  let fetchPlayer: jest.Mock;
  let open: jest.SpyInstance;

  beforeEach(() => {
    onSuccess.mockClear();
    packages = [];
    fetchPlayer = jest.fn(async (_address: unknown, init?: RequestInit) => {
      if (init?.body instanceof Blob)
        packages.push(await JSZip.loadAsync(init.body));
      return {
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(0),
        json: async () => ({ success: true }),
      };
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: fetchPlayer,
    });
    open = jest.spyOn(window, 'open').mockReturnValue(null);
  });

  afterEach(() => {
    if (originalFetch)
      Object.defineProperty(globalThis, 'fetch', originalFetch);
    else Reflect.deleteProperty(globalThis, 'fetch');
    open.mockRestore();
  });

  /** Sends the course with this id to the player and returns the error text. */
  const launchWith = async (
    courseId: string | null | undefined,
    source = 'address',
  ) => {
    mockFs.fs = createFsFromVolume(
      Volume.fromJSON({
        '/inBrowser/atlas/c/RC5.yaml': YAML.stringify({ ...course, courseId }),
      }),
    );
    const { result } = renderHook(() => useLaunchInPlayer());
    await act(() =>
      result.current.launch({
        currentLesson: lesson,
        blockName: 'Block',
        hasIpc: false,
        playerUrl: 'http://localhost/',
        rebuildPlayerZip: source === 'bundle',
        downloadCmi5Player: () => fetch('https://example.com/player.zip'),
        repoAccessObject:
          source === 'config'
            ? null
            : {
                repoName: 'atlas',
                fileSystemType: fsType.inBrowser,
              },
        currentCourse: { basePath: 'c' },
        useRealLaunchLink: false,
        lmsApiBase: '',
        lmsCourseId: '',
        lmsToken: '',
        resolvedActorName: '',
        actorHomePage: '',
        returnUrl: '',
        currentAuIndex: 0,
        selectedScenario: null,
        onSuccess,
      }),
    );
    return result.current.error;
  };

  it.each(['address', 'bundle', 'upload', 'config'])(
    'gives the next step when the test player cannot be reached during %s',
    async (step) => {
      if (step === 'upload') {
        for (let i = 0; i < 3; i++)
          fetchPlayer.mockResolvedValueOnce({
            ok: true,
            arrayBuffer: async () => new ArrayBuffer(0),
          });
      }
      fetchPlayer.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      expect(await launchWith('course', step)).toBe(
        'The test player did not answer. Check its address under Advanced, or use Preview.',
      );
      expect(open).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it('keeps the storage reason after the test player answered', async () => {
    fetchPlayer.mockImplementationOnce(async () => {
      jest
        .spyOn(mockFs.fs.promises, 'writeFile')
        .mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
    });
    expect(await launchWith('course')).toContain(
      'Free some space, then try again.',
    );
    expect(open).not.toHaveBeenCalled();
  });

  it.each([undefined, null])(
    'asks for a save and sends nothing when the id is %j',
    async (courseId) => {
      expect(await launchWith(courseId)).toBe(
        'Save the course first. It has no id yet, and the first save gives it one.',
      );
      expect(fetchPlayer).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it.each(['', '  '])('sends the id %j as it is', async (courseId) => {
    expect(await launchWith(courseId)).toBeNull();

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(packages).toHaveLength(1);
    const read = async (name: string) =>
      (await packages[0].file(name)?.async('string')) ?? '';
    const manifest = await read('cmi5.xml');
    expect(
      [...manifest.matchAll(/<(?:course|block|au) id="([^"]*)"/g)].map(
        ([, id]) => id,
      ),
    ).toEqual([courseId, `${courseId}/block`, `${courseId}/block/unit`]);
    const schema = JSON.parse(await read('UCC_Schema.json'));
    expect(schema.id).toBe(courseId);
    expect(schema.aus.map(({ id }: { id: string }) => id)).toEqual([
      `${courseId}/block/unit`,
    ]);
    const sent = YAML.parse(await read('compiled_course/blocks/c/RC5.yaml'));
    expect(sent.courseId).toBe(courseId);
  });
});

describe('on the desktop', () => {
  const { ipc } = window;
  const lesson: CourseAU = { auName: 'My unit', dirPath: '', slides: [] };
  const onSuccess = jest.fn();
  const testInPlayer = jest.fn();
  let open: jest.SpyInstance;

  beforeEach(() => {
    onSuccess.mockClear();
    testInPlayer.mockReset().mockResolvedValue({ success: true });
    window.ipc = { cmi5Build: jest.fn(), testInPlayer };
    open = jest.spyOn(window, 'open').mockReturnValue(null);
  });
  afterEach(() => {
    window.ipc = ipc;
    open.mockRestore();
  });

  const launch = async (
    more: Partial<
      Parameters<ReturnType<typeof useLaunchInPlayer>['launch']>[0]
    >,
  ) => {
    const { result } = renderHook(() => useLaunchInPlayer());
    await act(() =>
      result.current.launch({
        currentLesson: lesson,
        blockName: 'First block',
        hasIpc: true,
        playerUrl: 'http://localhost:4201/index.html',
        rebuildPlayerZip: false,
        repoAccessObject: {
          repoName: 'atlas',
          fileSystemType: fsType.localFileSystem,
        },
        currentCourse: { basePath: 'group/tides' },
        useRealLaunchLink: false,
        lmsApiBase: '',
        lmsCourseId: '',
        lmsToken: '',
        resolvedActorName: '',
        actorHomePage: '',
        returnUrl: '',
        currentAuIndex: 0,
        selectedScenario: null,
        onSuccess,
        ...more,
      }),
    );
    return result.current.error;
  };

  it.each([
    ['tides/unit', 'tides/unit'],
    ['', 'first-block/my-unit'],
  ])(
    'names the saved lesson with the folder "%s" and opens the player once',
    async (dirPath, folder) => {
      expect(
        await launch({ currentLesson: { ...lesson, dirPath } }),
      ).toBeNull();
      expect(testInPlayer.mock.calls).toEqual([
        ['atlas', 'group/tides', folder, 'http://localhost:4201/index.html'],
      ]);
      expect(open.mock.calls).toEqual([
        ['http://localhost:4201/index.html', '_blank'],
      ]);
      expect(onSuccess).toHaveBeenCalledTimes(1);
    },
  );

  it('opens only the link of the learning system, after the lesson is loaded', async () => {
    const { fetch } = window;
    const order: string[] = [];
    testInPlayer.mockImplementation(async () => {
      order.push('loaded');
      return { success: true };
    });
    window.fetch = jest.fn(async () => {
      order.push('link');
      return {
        ok: true,
        json: async () => ({ url: 'https://example.com/index.html?a=1' }),
      } as Response;
    });
    const error = await launch({
      useRealLaunchLink: true,
      lmsApiBase: 'https://example.com',
      lmsCourseId: '1',
      lmsToken: 'made-up',
      resolvedActorName: 'Learner',
    });
    window.fetch = fetch;
    expect(error).toBeNull();
    expect(order).toEqual(['loaded', 'link']);
    expect(open.mock.calls).toEqual([
      ['http://localhost:4201/index.html?a=1', '_blank'],
    ]);
  });

  it('shows why the lesson was not loaded, and opens nothing', async () => {
    const error = 'The player cannot be reached.';
    testInPlayer.mockResolvedValue({ success: false, error });
    expect(await launch({})).toBe(error);
    expect(open).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it.each([{ repoAccessObject: null }, { currentCourse: null }])(
    'asks for an open course with %j',
    async (missing) => {
      expect(await launch(missing)).toBe('Open a course of a project first.');
      expect(testInPlayer).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    },
  );
});
