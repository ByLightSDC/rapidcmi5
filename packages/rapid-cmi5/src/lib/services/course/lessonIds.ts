import {
  CourseAU,
  CourseData,
  generateBlockId,
  getLessonId,
} from '@rapid-cmi5/cmi5-build-common';

// An LMS keeps the credit of a learner under the id of the lesson. These functions
// keep that id when a lesson is renamed, and give a new lesson an id of its own.

/**
 * Returns the id of a lesson without the part of the course, such as "net/intro".
 * It is undefined when the lesson has a keptId that the build refuses.
 */
function idOf(
  blockName: string,
  au: Pick<CourseAU, 'auName' | 'keptId'>,
): string | undefined {
  const blockId = generateBlockId({ courseId: '', blockName });
  // A course that is imported is not checked yet, so its names can be numbers.
  const lesson = { ...au, auName: String(au.auName) };
  try {
    return getLessonId({ blockId, au: lesson }).slice(1);
  } catch {
    return undefined;
  }
}

/**
 * Returns the same id for a lesson as it stands in the course file. There a keptId
 * without a value counts as no line.
 */
export function idInFile(
  blockName: string,
  { auName, keptId }: { auName?: unknown; keptId?: unknown },
): string | undefined {
  const line = keptId ?? '';
  if (typeof line !== 'string') return undefined;
  return idOf(blockName, {
    auName: String(auName),
    keptId: line === '' ? undefined : line,
  });
}

function idFromNames(blockName: string, au: CourseAU): string {
  const blockId = generateBlockId({ courseId: '', blockName });
  return getLessonId({ blockId, au: { auName: String(au.auName) } }).slice(1);
}

/**
 * Writes the id into the lesson, or leaves it out when the names give the same id.
 * A line that is there stays while another lesson has the id, because it shows that
 * only the author can decide which lesson keeps it.
 *
 * The line always stands right after the name. If two authors rename the same
 * lesson, Git then does not put it into the file twice.
 */
function withId(
  blockName: string,
  au: CourseAU,
  id: string,
  isShared = false,
): CourseAU {
  const isFromNames = id === idFromNames(blockName, au);
  if (isFromNames && au.keptId === undefined) return au;
  const { keptId: _keptId, auName, ...rest } = au;
  return isFromNames && !isShared
    ? { auName, ...rest }
    : { auName, keptId: id, ...rest };
}

/**
 * Returns the id, or the id with a random ending when another lesson has it. A
 * number would not do, because "Intro 2" is a name that a lesson can have.
 */
function freeId(id: string, taken: Set<string | undefined>): string {
  // The builder uses at most 50 characters of a lesson in the names of lab links,
  // so a long name is cut to keep the ending in them.
  const start = id.slice(0, id.indexOf('/') + 42);
  let next = id;
  while (taken.has(next)) {
    // Unlike randomUUID, this also works in a page that is served over HTTP.
    const ending = [...crypto.getRandomValues(new Uint8Array(4))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    next = `${start}_${ending}`;
  }
  return next;
}

/** Returns a new lesson with an id that no lesson of the course has. */
export function withOwnId(
  { blocks }: CourseData,
  blockName: string,
  au: CourseAU,
): CourseAU {
  const taken = new Set(
    blocks.flatMap((block) =>
      block.aus.map((other) => idOf(block.blockName, other)),
    ),
  );
  return withId(blockName, au, freeId(idFromNames(blockName, au), taken));
}

/**
 * Returns the course with a new name for one lesson, which keeps its id.
 *
 * A lesson that is not in the course file yet gets the id of its new name, because
 * nobody can have taken it, and a kept id could belong to a lesson of another author.
 *
 * Lessons can share an id when the file was merged by Git or written by hand. If one
 * of them has a keptId, only the author knows which lesson learners have taken. So
 * the renamed lesson keeps the id too, and the build stops until the author decides.
 * If none has a keptId, the new name decides, so that a rename makes the ids
 * different again.
 */
export function renameLesson(
  course: CourseData,
  blockIndex: number,
  lessonIndex: number,
  auName: string,
  isNew = false,
): CourseData {
  const { blockName, aus } = course.blocks[blockIndex];
  const target = aus[lessonIndex];
  const renamed = { ...target, auName };
  const replaceTarget = (au: CourseAU | undefined): CourseData => ({
    ...course,
    blocks: course.blocks.map((block, i) =>
      i === blockIndex
        ? {
            ...block,
            aus: block.aus.flatMap((other, j) =>
              j === lessonIndex ? (au ?? []) : other,
            ),
          }
        : block,
    ),
  });
  const withoutTarget = replaceTarget(undefined);
  if (isNew) return replaceTarget(withOwnId(withoutTarget, blockName, renamed));

  const id = idOf(blockName, target);
  // A keptId that the build refuses stays, so that the build still names it.
  if (id === undefined) return replaceTarget(renamed);

  const sharing = withoutTarget.blocks.flatMap((block) =>
    block.aus.filter((au) => idOf(block.blockName, au) === id),
  );
  const isShared = sharing.length > 0;
  const isRepair =
    isShared &&
    [target, ...sharing].every(({ keptId }) => keptId === undefined);
  if (!isRepair) return replaceTarget(withId(blockName, renamed, id, isShared));

  // A new name that gives the shared id again must not turn it into a kept one.
  return idFromNames(blockName, renamed) === id
    ? replaceTarget(renamed)
    : replaceTarget(withOwnId(withoutTarget, blockName, renamed));
}

/**
 * Returns a course that starts under a new course id, without any kept id. When
 * two names give the same id, the second lesson gets one of its own.
 */
export function startNewIds(course: CourseData): CourseData {
  const taken = new Set<string>();
  return {
    ...course,
    blocks: course.blocks.map((block) => ({
      ...block,
      aus: block.aus.map((au) => {
        const id = freeId(idFromNames(block.blockName, au), taken);
        taken.add(id);
        return withId(block.blockName, au, id);
      }),
    })),
  };
}
