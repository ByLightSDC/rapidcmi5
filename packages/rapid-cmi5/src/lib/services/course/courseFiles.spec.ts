import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

import { GitOperations } from '../git/gitOperations';
import { createNewFsInstance } from '../storage/gitFsInstance';
import { fsType } from '../storage/repository';
import { isSameCourse } from './courseFiles';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  getCourseDataInFs,
} from './useCourseOperationsUtils';

const r = { fileSystemType: fsType.inBrowser, repoName: 'training' };
const slideWithKsats = [
  '# Quiz',
  '',
  '```json',
  '{"ksats": ["K0001"]}',
  '```',
].join('\n');

let fsInstance: ReturnType<typeof createNewFsInstance>;
let volume: InstanceType<typeof Volume>;
let courseFile: string;
let courseData: CourseData;

const readFiles = async () => {
  const files = await getCourseDataInFs({ r, fsInstance, coursePath: 'first' });
  if (!files) throw Error('The course was not read');
  return files;
};
const edit = (change: (course: CourseData) => void) => {
  const edited = structuredClone(courseData);
  change(edited);
  return edited;
};

beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  volume = new Volume();
  fsInstance = createNewFsInstance(false);
  fsInstance.fs = createFsFromVolume(volume);
  await new GitOperations(fsInstance).initGitRepo(r, 'work');
  const course = await createCourseInFs({
    r,
    fsInstance,
    availableCourses: [],
    courseTitle: 'first',
    courseDescription: '',
    courseId: 'https://example.com/first',
    courseAu: 'Introduction',
  });
  if (!course.courseData) throw Error('The course was not created');
  courseData = course.courseData;
  courseFile = Object.keys(volume.toJSON()).find((path) =>
    path.endsWith('first/RC5.yaml'),
  ) as string;
});

afterEach(() => jest.restoreAllMocks());

it('finds a course unchanged that the app saved itself', async () => {
  const edited = edit(({ blocks: [{ aus }] }) => {
    aus[0].slides[0].content = slideWithKsats;
    aus[0].rangeosScenarioName = undefined;
  });
  const saved = await computeCourseFromJsonFs({
    r,
    fsInstance,
    course: { basePath: 'first', courseData: edited },
    courseOperationsSet: {
      [edited.blocks[0].aus[0].slides[0].filepath]: Operation.Edit,
    },
  });
  const files = await readFiles();

  expect(files.blocks[0].aus[0]).toMatchObject({ ksats: ['K0001'] });
  expect(isSameCourse(files, saved.courseData)).toBe(true);
  expect(isSameCourse(files, edited)).toBe(true);
  expect(isSameCourse(files, courseData)).toBe(false);
});

it('does not mind in what order a file lists its settings', async () => {
  const { blocks, ...settings } = YAML.parse(
    volume.readFileSync(courseFile, 'utf8') as string,
  );
  const reversed = Object.fromEntries(Object.entries(settings).reverse());
  volume.writeFileSync(courseFile, YAML.stringify({ blocks, ...reversed }));

  expect(isSameCourse(await readFiles(), courseData)).toBe(true);
});

it('ignores what the app fills in when it opens a course', () => {
  const opened = edit((course) => {
    course.gitBranch = 'other';
    course.blocks[0].aus[0].rangeosScenarioName = 'Scenario';
    course.blocks[0].aus[0].rangeosScenarioUUID = 'uuid';
    course.blocks[0].aus[0].promptClassId = true;
  });

  expect(isSameCourse(opened, courseData)).toBe(true);
});

it.each<[string, (course: CourseData) => void]>([
  ['the course title', (course) => (course.courseTitle = 'Other')],
  ['a lesson name', ({ blocks }) => (blocks[0].aus[0].auName = 'Other')],
  [
    'the text of a slide',
    ({ blocks }) => (blocks[0].aus[0].slides[0].content = 'Other'),
  ],
  [
    'the number of slides',
    ({ blocks: [{ aus }] }) => aus[0].slides.push(aus[0].slides[0]),
  ],
])('notices a change of %s', (_what, change) => {
  expect(isSameCourse(edit(change), courseData)).toBe(false);
});
