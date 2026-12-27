import { CourseAU, CourseData, SlideType } from '@rapid-cmi5/cmi5-build-common';

import { slideText } from './saveProgress';

/** Puts the keys in one order, because a file can list them in another one. */
const sortKeys = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
      )
    : value;

const lessonFiles = ({
  ksats,
  promptClassId,
  rangeosScenarioName,
  rangeosScenarioUUID,
  teamSSOEnabled,
  ...lesson
}: CourseAU) => ({
  ...lesson,
  slides: lesson.slides.map((slide: SlideType) => ({
    ...slide,
    content: slideText(slide),
  })),
});

/** Leaves out what the app itself fills in when it saves or opens a course. */
const courseFiles = ({
  buildTime,
  gitBranch,
  rc5Version,
  remoteGitUrl,
  ...course
}: CourseData) =>
  JSON.stringify(
    {
      ...course,
      blocks: course.blocks.map((block) => ({
        ...block,
        aus: block.aus.map(lessonFiles),
      })),
    },
    sortKeys,
  );

/** Tells whether two courses hold the same work of an author. */
export const isSameCourse = (a: CourseData, b: CourseData) =>
  a === b || courseFiles(a) === courseFiles(b);
