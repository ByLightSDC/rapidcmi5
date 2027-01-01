import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';
import { GitOperations } from '../../git/gitOperations';
import { GitFS } from '../../storage/fileSystem';
import { FileState, RepoAccessObject } from '../../storage/repository';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  createLesson,
  getCourseDataInFs,
} from '../useCourseOperationsUtils';

export interface TestContext {
  instance: GitFS;
  r: RepoAccessObject;
  fileState: FileState;
  gitOps: GitOperations;
}

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Creates a basic test course with default values
 */
export async function createTestCourse(
  ctx: TestContext,
  overrides?: {
    courseTitle?: string;
    courseId?: string;
    courseDescription?: string;
    courseAu?: string;
  },
) {
  const defaults = {
    courseTitle: 'test',
    courseId: 'https://test',
    courseDescription: 'test',
    courseAu: 'test',
  };

  const params = { ...defaults, ...overrides };

  return await createCourseInFs({
    availableCourses: ctx.fileState.availableCourses,
    courseTitle: params.courseTitle,
    fsInstance: ctx.instance,
    r: ctx.r,
    courseAu: params.courseAu,
    courseId: params.courseId,
    courseDescription: params.courseDescription,
  });
}

/**
 * Verifies basic course structure and metadata
 */
export async function verifyCourseStructure(
  ctx: TestContext,
  coursePath: string,
  expectedTitle: string,
) {
  const courseData = await getCourseDataInFs({
    r: ctx.r,
    fsInstance: ctx.instance,
    coursePath,
    getContents: true,
  });

  if (!courseData) throw new Error('Failed to read the course.');
  expect(courseData.courseTitle).toBe(expectedTitle);
  expect(courseData.blocks).toBeDefined();
  expect(Array.isArray(courseData.blocks)).toBe(true);

  return courseData;
}

/**
 * Creates a lesson and verifies it was added correctly
 */
export async function createAndVerifyLesson(
  ctx: TestContext,
  coursePath: string,
  courseData: CourseData,
  lessonName: string,
  blockIndex = 0,
) {
  const updatedCourseData = await createLesson({
    auName: lessonName,
    blockIndex,
    courseData,
    coursePath,
    fsInstance: ctx.instance,
    r: ctx.r,
  });

  expect(updatedCourseData).toBeTruthy();
  expect(updatedCourseData.blocks[blockIndex].aus).toBeDefined();

  return updatedCourseData;
}

/**
 * Syncs course changes to filesystem
 */
export async function syncCourseToFs(
  ctx: TestContext,
  coursePath: string,
  courseData: CourseData,
  operations: Record<string, Operation>,
) {
  await computeCourseFromJsonFs({
    course: { basePath: coursePath, courseData },
    courseOperationsSet: operations,
    fsInstance: ctx.instance,
    r: ctx.r,
  });

  const syncedCourse = await getCourseDataInFs({
    r: ctx.r,
    fsInstance: ctx.instance,
    coursePath,
    getContents: true,
  });
  if (!syncedCourse) throw new Error('Failed to read the synced course.');
  return syncedCourse;
}
