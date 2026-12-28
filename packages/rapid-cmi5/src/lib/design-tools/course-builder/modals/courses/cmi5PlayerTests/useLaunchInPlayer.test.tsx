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
          hasIpc: false,
          playerUrl: 'http://localhost/',
          configPath: '',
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
  const launchWith = async (courseId: string | null | undefined) => {
    mockFs.fs = createFsFromVolume(
      Volume.fromJSON({
        '/inBrowser/atlas/c/RC5.yaml': YAML.stringify({ ...course, courseId }),
      }),
    );
    const { result } = renderHook(() => useLaunchInPlayer());
    await act(() =>
      result.current.launch({
        currentLesson: lesson,
        hasIpc: false,
        playerUrl: 'http://localhost/',
        configPath: '',
        rebuildPlayerZip: false,
        repoAccessObject: {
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
