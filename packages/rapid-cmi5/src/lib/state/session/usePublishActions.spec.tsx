import { renderHook } from '@testing-library/react';
import {
  FolderStruct,
  readCourseForExport,
} from '@rapid-cmi5/cmi5-build-common';
import { usePublishActions } from './usePublishActions';
import { createFsFromVolume, Volume } from 'memfs';
import { GitFS } from '../../services/storage/fileSystem';
import { fsType } from '../store/repoManagerReducer';

const mockProcessAu = jest.fn();
const mockRepo: {
  currentBranch: string | null;
  fileState: { selectedCourse: { basePath: string } | null };
} = {
  currentBranch: 'main',
  fileState: { selectedCourse: { basePath: 'course' } },
};

jest.mock('react-redux', () => ({
  useSelector: () => mockRepo,
}));
jest.mock('@rapid-cmi5/ui', () => ({
  debugLog: jest.fn(),
  debugLogError: jest.fn(),
  useRangeApi: () => ({ isRangeEnabled: true, processAu: mockProcessAu }),
}));
// The real context module loads the whole editor, and the hook only needs this helper.
jest.mock('./GitContext', () => ({
  getRepoAccess: (repoAccessObject: unknown) => repoAccessObject,
}));

const repo = { repoName: 'project', fileSystemType: fsType.localFileSystem };
const courseYaml = `
courseId: https://example.com/course
courseTitle: Course
blocks:
  - blockName: Block
    aus:
      - auName: Unit
        rangeosScenarioName: Lab
        slides: []
`;
const cmi5Build = jest.fn();

const file = (id: string, content: string): FolderStruct => ({
  id,
  name: id.slice(id.lastIndexOf('/') + 1),
  isBranch: false,
  content,
});

const courseFiles = (yaml: string, lesson: FolderStruct[]) => [
  file('course/RC5.yaml', yaml),
  { id: 'course/unit', name: 'unit', isBranch: true, children: lesson },
];

const savedPackage = (yaml = courseYaml, lesson: FolderStruct[] = []) => {
  const warnings: string[] = [];
  const { courseData } = readCourseForExport(
    courseFiles(yaml, lesson),
    'course',
    (message) => warnings.push(message),
  );
  return {
    success: true,
    canceled: false,
    filePath: '/downloads/package.zip',
    courseData,
    warnings,
  };
};

const exportCourse = (reportMissingSlide?: (message: string) => void) => {
  const fs = new GitFS(true);
  const { result } = renderHook(() => usePublishActions(fs, repo));
  return result.current.handleDownloadCmi5Zip(
    { zipName: 'package' },
    reportMissingSlide,
    async () => true,
  );
};

describe('exporting a package from the desktop app', () => {
  const originalIpc = window.ipc;

  beforeEach(() => {
    jest.clearAllMocks();
    mockProcessAu.mockResolvedValue(true);
    window.ipc = { cmi5Build, testInPlayer: jest.fn() };
  });

  afterAll(() => {
    window.ipc = originalIpc;
  });

  describe('in a folder without Git', () => {
    beforeEach(() => {
      mockRepo.currentBranch = null;
    });

    afterEach(() => {
      mockRepo.currentBranch = 'main';
      mockRepo.fileState.selectedCourse = { basePath: 'course' };
    });

    it('exports the open course', async () => {
      cmi5Build.mockResolvedValue(savedPackage());
      await expect(exportCourse()).resolves.toEqual({
        filePath: '/downloads/package.zip',
      });
    });

    it('still requires an open course', async () => {
      mockRepo.fileState.selectedCourse = null;
      await expect(exportCourse()).rejects.toThrow(
        'Open a course before exporting.',
      );
      expect(cmi5Build).not.toHaveBeenCalled();
    });
  });

  it('reports the refused link from the builder even when the window cannot read the course', async () => {
    const message =
      'The link "course/unit" leads to a missing file, so the course cannot be exported. Replace the link with the files themselves, or remove it.';
    cmi5Build.mockRejectedValue(new Error(message));
    const fs = new GitFS(true);
    const read = jest.spyOn(fs, 'getFolderStructure').mockResolvedValue([]);
    const { result } = renderHook(() => usePublishActions(fs, repo));

    await expect(
      result.current.handleDownloadCmi5Zip({ zipName: 'package' }),
    ).rejects.toThrow(message);
    expect(read.mock.invocationCallOrder[0]).toBeLessThan(
      cmi5Build.mock.invocationCallOrder[0],
    );
    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('creates no mappings when the author cancels the export', async () => {
    cmi5Build.mockResolvedValue({ success: false, canceled: true });

    await expect(exportCourse()).resolves.toBe('canceled');

    expect(cmi5Build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('reports a failed build and creates no mappings', async () => {
    cmi5Build.mockResolvedValue({ success: false, canceled: false });

    await expect(exportCourse()).rejects.toThrow(
      'The package could not be built',
    );

    expect(cmi5Build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('reports a package that could not be written and creates no mappings', async () => {
    cmi5Build.mockRejectedValue(new Error('The disk is full'));

    await expect(exportCourse()).rejects.toThrow('The disk is full');

    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('creates one mapping per unit after the package is saved', async () => {
    cmi5Build.mockResolvedValue(savedPackage());

    await expect(exportCourse()).resolves.toEqual({
      filePath: '/downloads/package.zip',
    });

    expect(cmi5Build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).toHaveBeenCalledWith(
      expect.objectContaining({ auName: 'Unit' }),
      'https://example.com/course/block',
    );
  });

  describe('from a course folder with another name than in RC5.yaml', () => {
    const renamedYaml = courseYaml.replace(
      'slides: []',
      `dirPath: recorded/unit
        slides:
          - slideTitle: Start
            filepath: recorded/unit/start.md
          - slideTitle: End
            filepath: recorded/unit/end.md`,
    );
    const start = file('course/unit/start.md', '# Start');

    it('maps both slide files from a complete copy', async () => {
      const end = file('course/unit/end.md', '# End');
      cmi5Build.mockResolvedValue(savedPackage(renamedYaml, [start, end]));
      await expect(exportCourse()).resolves.toEqual({
        filePath: '/downloads/package.zip',
      });
      expect(mockProcessAu.mock.calls[0][0].slides).toEqual([
        {
          slideTitle: 'Start',
          filepath: 'recorded/unit/start.md',
          content: '# Start',
        },
        {
          slideTitle: 'End',
          filepath: 'recorded/unit/end.md',
          content: '# End',
        },
      ]);
    });

    it('maps a slide found at its relative path and names the missing slide', async () => {
      const mixed = renamedYaml.replace(
        'recorded/unit/start.md',
        'unit/start.md',
      );
      cmi5Build.mockResolvedValue(savedPackage(mixed, [start]));
      const reportMissingSlide = jest.fn();

      await expect(exportCourse(reportMissingSlide)).resolves.toEqual({
        filePath: '/downloads/package.zip',
      });

      expect(mockProcessAu).toHaveBeenCalledWith(
        expect.objectContaining({
          slides: [
            {
              slideTitle: 'Start',
              filepath: 'unit/start.md',
              content: '# Start',
            },
            { slideTitle: 'End', filepath: 'recorded/unit/end.md' },
          ],
        }),
        'https://example.com/course/block',
      );
      expect(reportMissingSlide.mock.calls).toEqual([
        [
          'The slide file "recorded/unit/end.md" was not found in the course folder. ' +
            'The slide "End" is empty.',
        ],
      ]);
    });

    it('stops before the package is built when no slide is found', async () => {
      cmi5Build.mockImplementation(async () => savedPackage(renamedYaml));
      await expect(exportCourse()).rejects.toThrow(
        'No slide file was found in the course folder "course", so the course cannot be exported. ' +
          'Check the slide paths in RC5.yaml.',
      );

      expect(cmi5Build).toHaveBeenCalledTimes(1);
      expect(mockProcessAu).not.toHaveBeenCalled();
    });
  });
});

describe('exporting a course that has no id until its first save', () => {
  const message =
    'Save the course first. It has no id yet, and the first save gives it one.';
  const originalIpc = window.ipc;

  beforeEach(() => jest.clearAllMocks());

  afterEach(() => {
    window.ipc = originalIpc;
  });

  it.each(['', 'courseId:'])(
    'asks for a save in the browser when the file has "%s"',
    async (idLine) => {
      const yaml = courseYaml.replace(/courseId: .*/, idLine);
      const volume = Volume.fromJSON({
        '/inBrowser/project/course/RC5.yaml': yaml,
      });
      const before = volume.toJSON();
      const fs = new GitFS(false);
      fs.fs = createFsFromVolume(volume);
      const downloadPlayer = jest.fn();
      const { result } = renderHook(() =>
        usePublishActions(
          fs,
          { ...repo, fileSystemType: fsType.inBrowser },
          downloadPlayer,
        ),
      );

      await expect(
        result.current.handleDownloadCmi5Zip({ zipName: 'package' }),
      ).rejects.toThrow(new Error(message));

      expect(downloadPlayer).not.toHaveBeenCalled();
      expect(mockProcessAu).not.toHaveBeenCalled();
      expect(volume.toJSON()).toEqual(before);
    },
  );

  it.each(["courseId: ''", "courseId: '  '"])(
    'goes on in the browser when the file has "%s"',
    async (idLine) => {
      const fs = new GitFS(false);
      fs.fs = createFsFromVolume(
        Volume.fromJSON({
          '/inBrowser/project/course/RC5.yaml': courseYaml.replace(
            /courseId: .*/,
            idLine,
          ),
        }),
      );
      // The build itself is not a part of this case, so it ends at the player.
      const downloadPlayer = jest.fn().mockRejectedValue(new Error('player'));
      const { result } = renderHook(() =>
        usePublishActions(
          fs,
          { ...repo, fileSystemType: fsType.inBrowser },
          downloadPlayer,
        ),
      );

      await expect(
        result.current.handleDownloadCmi5Zip({ zipName: 'package' }),
      ).rejects.toThrow(
        new Error(
          'The course player could not be loaded. Reload RapidCMI5 and try exporting again.',
        ),
      );
      expect(downloadPlayer).toHaveBeenCalledTimes(1);
    },
  );

  it('loads the player once for the size and the export, but again after a failure', async () => {
    const fs = new GitFS(false);
    fs.fs = createFsFromVolume(
      Volume.fromJSON({ '/inBrowser/project/course/RC5.yaml': courseYaml }),
    );
    // Neither step can use this file, which does not matter for the count.
    const blob = new Blob(['player']);
    blob.arrayBuffer = async () => new ArrayBuffer(2);
    const downloadPlayer = jest
      .fn(async () => ({ blob: async () => blob }))
      .mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() =>
      usePublishActions(
        fs,
        { ...repo, fileSystemType: fsType.inBrowser },
        downloadPlayer,
      ),
    );
    const course = await result.current.readSavedCourse();
    if (!course) throw new Error('The course could not be read.');

    await expect(result.current.measurePackage(course)).rejects.toThrow(
      'offline',
    );
    await expect(result.current.measurePackage(course)).rejects.toThrow('zip');
    await expect(
      result.current.handleDownloadCmi5Zip({ zipName: 'package' }),
    ).rejects.toThrow('could not be loaded');
    expect(downloadPlayer).toHaveBeenCalledTimes(2);
  });

  it('shows only the text for the author in the desktop app', async () => {
    window.ipc = { cmi5Build, testInPlayer: jest.fn() };
    // Electron puts the name of the call before the text of an error.
    cmi5Build.mockRejectedValue(
      new Error(`Error invoking remote method 'cmi5Build': Error: ${message}`),
    );

    await expect(exportCourse()).rejects.toThrow(new Error(message));

    expect(mockProcessAu).not.toHaveBeenCalled();
  });
});

it('reads the saved course in the browser without reading its media', async () => {
  const repo = { repoName: 'project', fileSystemType: fsType.inBrowser };
  const volume = Volume.fromJSON({
    '/inBrowser/project/course/RC5.yaml': courseYaml,
    '/inBrowser/project/course/unit/tour.mp4': 'A long video',
  });
  const fs = new GitFS(false);
  fs.fs = createFsFromVolume(volume);
  const read = jest.spyOn(fs.fs.promises, 'readFile');
  const { result } = renderHook(() => usePublishActions(fs, repo));

  await expect(result.current.readSavedCourse()).resolves.toMatchObject({
    courseData: { courseTitle: 'Course' },
  });
  expect(read.mock.calls.map(([path]) => path)).toEqual([
    '/inBrowser/project/course/RC5.yaml',
  ]);
});

it('reports a missing slide file even when the project has fallback text', async () => {
  const repo = { repoName: 'project', fileSystemType: fsType.inBrowser };
  const volume = Volume.fromJSON({
    '/inBrowser/project/course/RC5.yaml': courseYaml.replace(
      'slides: []',
      `slides:
          - slideTitle: Lost
            filepath: course/unit/lost.md
            content: Old text`,
    ),
  });
  const fs = new GitFS(false);
  fs.fs = createFsFromVolume(volume);
  const { result } = renderHook(() => usePublishActions(fs, repo));
  const report = jest.fn();
  await result.current.readSavedCourse(report);
  expect(report).toHaveBeenCalledWith(
    expect.stringContaining('The slide "Lost"'),
  );
});

describe('confirming lab links for the saved package', () => {
  const originalIpc = window.ipc;
  const unlinkedYaml = courseYaml.replace('rangeosScenarioName: Lab', '');

  beforeEach(() => {
    jest.clearAllMocks();
    window.ipc = { cmi5Build, testInPlayer: jest.fn() };
    cmi5Build.mockResolvedValue(savedPackage());
    mockProcessAu.mockResolvedValue(true);
  });
  afterEach(() => {
    window.ipc = originalIpc;
  });

  it('skips a failed link on retry without reporting a second web download', async () => {
    const fs = new GitFS(false);
    fs.fs = createFsFromVolume(
      Volume.fromJSON({ '/inBrowser/project/course/RC5.yaml': courseYaml }),
    );
    jest.spyOn(fs, 'downloadCmi5PlayerIfNeeded').mockResolvedValue(undefined);
    const build = jest
      .spyOn(fs, 'buildCmi5Course')
      .mockResolvedValue(undefined);
    mockProcessAu.mockRejectedValueOnce(new Error('Unavailable'));
    const { result } = renderHook(() =>
      usePublishActions(
        fs,
        { ...repo, fileSystemType: fsType.inBrowser },
        jest.fn(),
      ),
    );
    const request = { zipName: 'package' };
    await expect(
      result.current.handleDownloadCmi5Zip(
        request,
        undefined,
        async () => true,
      ),
    ).rejects.toThrow('Export again');
    const skip = jest.fn(async () => false);
    await expect(
      result.current.handleDownloadCmi5Zip(request, undefined, skip),
    ).resolves.toBe('skipped');
    expect(skip).toHaveBeenCalledWith(['Unit'], 'previous');
    expect(build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).toHaveBeenCalledTimes(1);
  });

  it('does not attempt a lab link without approval', async () => {
    const fs = new GitFS(true);
    const { result } = renderHook(() => usePublishActions(fs, repo));
    await expect(
      result.current.handleDownloadCmi5Zip({ zipName: 'package' }),
    ).resolves.toEqual({ filePath: '/downloads/package.zip' });
    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'asks only after saving and respects the answer %s',
    async (answer) => {
      const fs = new GitFS(true);
      const { result } = renderHook(() => usePublishActions(fs, repo));
      const confirm = jest.fn(async () => {
        expect(mockProcessAu).not.toHaveBeenCalled();
        return answer;
      });
      await expect(
        result.current.handleDownloadCmi5Zip(
          { zipName: 'package' },
          undefined,
          confirm,
        ),
      ).resolves.toEqual({ filePath: '/downloads/package.zip' });
      expect(confirm).toHaveBeenCalledWith(['Unit'], {
        filePath: '/downloads/package.zip',
      });
      expect(cmi5Build.mock.invocationCallOrder[0]).toBeLessThan(
        confirm.mock.invocationCallOrder[0],
      );
      expect(mockProcessAu).toHaveBeenCalledTimes(answer ? 1 : 0);
    },
  );

  it('neither asks nor calls the service for a course without lab links', async () => {
    cmi5Build.mockResolvedValue(savedPackage(unlinkedYaml));
    const fs = new GitFS(true);
    const { result } = renderHook(() => usePublishActions(fs, repo));
    const confirm = jest.fn(async () => true);
    await result.current.handleDownloadCmi5Zip(
      { zipName: 'package' },
      undefined,
      confirm,
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(mockProcessAu).not.toHaveBeenCalled();
  });
});
