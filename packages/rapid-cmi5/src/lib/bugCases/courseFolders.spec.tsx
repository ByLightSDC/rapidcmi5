import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';
import YAML from 'yaml';
import courseBuilder from '../redux/courseBuilderReducer';
import { fsType } from '../redux/repoManagerReducer';
import { useCourseOperations } from '../design-tools/course-builder/GitViewer/session/useCourseOperations';
import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';
import {
  getRepoPath,
  GitOperations,
} from '../design-tools/course-builder/GitViewer/utils/gitOperations';
import {
  createCourseInFs,
  findAllCourses,
  getCourseDataInFs,
} from '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils';

const r = { repoName: 'library', fileSystemType: fsType.inBrowser };
const root = getRepoPath(r);
const courseId = 'https://example.com/training';
const lesson = 'intro/start.md';
const original = '# My draft';
const imported = '# Welcome';

beforeEach(() => {
  // The test encoder returns bytes from a different realm that memfs would store as text.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
});

afterEach(() => jest.restoreAllMocks());

async function project() {
  const volume = new Volume();
  const fs = createFsFromVolume(volume);
  const fsInstance = new GitFS();
  fsInstance.fs = fs;
  await new GitOperations(fsInstance).initGitRepo(r);
  return { volume, fs, fsInstance };
}

async function archive() {
  const data: CourseData = {
    courseId: 'https://example.com/source',
    courseTitle: 'Source',
    rc5Version: '0.0.1',
    blocks: [
      {
        blockName: 'source',
        aus: [
          {
            auName: 'Intro',
            dirPath: 'source/intro',
            slides: [{ slideTitle: 'Start', filepath: `source/${lesson}` }],
          },
        ],
      },
    ],
  };
  const zip = new JSZip();
  // The slide must reach disk before the metadata write can fail.
  zip.file(`compiled_course/blocks/source/${lesson}`, imported);
  zip.file('compiled_course/blocks/source/RC5.yaml', YAML.stringify(data));
  const bytes = await zip.generateAsync({ type: 'arraybuffer' });
  const file = new File([bytes], 'source.zip');
  // The test environment does not implement File.arrayBuffer.
  file.arrayBuffer = async () => bytes;
  return file;
}

async function refuseMetadata(folder: 'new' | 'locked' | 'existing') {
  const { fs, fsInstance, volume } = await project();
  const path = `${root}/training`;
  if (folder === 'existing') {
    await fsInstance.createFile(r, 'training/notes.txt', original);
  }
  const before = volume.toJSON(path);
  const { promises } = fs;
  const write = promises.writeFile.bind(promises);
  let slideAtFailure: string | undefined;
  jest.spyOn(promises, 'writeFile').mockImplementation(async (...args) => {
    if (args[0] === `${path}/RC5.yaml`) {
      slideAtFailure = fs.readFileSync(`${path}/${lesson}`).toString();
      throw new Error('Metadata write refused');
    }
    return write(...args);
  });
  if (folder === 'locked') {
    jest
      .spyOn(promises, 'unlink')
      .mockRejectedValue(new Error('Permission denied'));
  }

  const store = configureStore({ reducer: { courseBuilder } });
  const { result } = renderHook(() => useCourseOperations(fsInstance, r), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  });
  const zipFile = await archive();
  const error = await result.current
    .createCourse({
      courseName: 'training',
      firstAuName: '',
      courseDescription: '',
      courseId,
      zipFile,
    })
    .then(
      () => null,
      (reason: unknown) => reason,
    );
  expect(slideAtFailure).toBe(imported);
  if (!(error instanceof Error))
    throw new Error('Expected the import to fail.');
  expect(error.message).toMatch(/import/i);
  return { before, after: volume.toJSON(path), message: error.message, path };
}

it('removes a new folder after a refused metadata write', async () => {
  const { before, after } = await refuseMetadata('new');
  expect(after).toEqual(before);
});

describe('A new folder that cannot be cleaned up', () => {
  let cleanedMessage: string;
  let message: string;

  beforeEach(async () => {
    const cleaned = await refuseMetadata('new');
    expect(cleaned.after).toEqual(cleaned.before);
    cleanedMessage = cleaned.message;

    const result = await refuseMetadata('locked');
    expect(result.after).toEqual({ [`${result.path}/${lesson}`]: imported });
    message = result.message;
  });

  // The author gets no direction to check the files left behind.
  it.failing('tells the author which folder needs attention', () => {
    expect({
      differs: message !== cleanedMessage,
      namesFolder: /\btraining\b/.test(message),
    }).toEqual({ differs: true, namesFolder: true });
  });
});

describe('A folder with existing work', () => {
  let folder: Awaited<ReturnType<typeof refuseMetadata>>;

  beforeEach(async () => {
    folder = await refuseMetadata('existing');
    expect(folder.before).toEqual({ [`${folder.path}/notes.txt`]: original });
  });

  // A failed import leaves an unwanted lesson alongside the author’s work.
  it.failing(
    'restores the entire folder after a refused metadata write',
    () => {
      expect(folder.after).toEqual(folder.before);
    },
  );
});

async function importBesideDraft(courseTitle: string) {
  const { fs, fsInstance } = await project();
  const draft = `My Course/${lesson}`;
  await fsInstance.createFile(r, draft, original);
  const readDraft = () => fs.readFileSync(`${root}/${draft}`, 'utf8');
  expect(readDraft()).toBe(original);
  const options = { r, fsInstance };
  const availableCourses = await findAllCourses(options);
  expect(availableCourses).toEqual([]);
  try {
    await createCourseInFs({
      ...options,
      availableCourses,
      courseTitle,
      courseId,
      courseDescription: '',
      courseAu: '',
      zipFile: await archive(),
    });
  } catch (error) {
    // A completed import can report failure when it looks in a different folder.
    if (
      courseTitle !== 'My Course' ||
      !(error instanceof Error) ||
      error.message !== 'Course Data Could Not Be Created'
    )
      throw error;
  }
  const courses = await findAllCourses(options);
  expect(courses).toHaveLength(1);
  const coursePath = courses[0].basePath;
  const reopened = await getCourseDataInFs({ ...options, coursePath });
  expect(reopened?.courseId).toBe(courseId);
  expect(reopened?.blocks[0].aus[0].slides[0].content).toBe(imported);
  return { coursePath, draft: readDraft() };
}

it('reopens a course imported by folder name beside the original draft', async () => {
  expect(await importBesideDraft('my-course')).toEqual({
    coursePath: 'my-course',
    draft: original,
  });
});

describe('Importing a title with spaces', () => {
  let result: Awaited<ReturnType<typeof importBesideDraft>>;

  beforeEach(async () => {
    result = await importBesideDraft('My Course');
  });

  // The author cannot reopen the course at its expected path.
  it.failing('reopens the course in the folder checked for conflicts', () => {
    expect(result.coursePath).toBe('my-course');
  });

  // The import overwrites the author’s draft in a different folder.
  it.failing('preserves the draft in the folder named after the title', () => {
    expect(result.draft).toBe(original);
  });
});
