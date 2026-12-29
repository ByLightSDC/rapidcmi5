import { CourseAU, CourseData } from '../types';
import { RC5_FILENAME } from './courseParser';
import { getLessonFolder } from './lessonFolder';
import { checkCourseId, NOT_ALLOWED_IN_XML } from './xmlCharacters';

function sanitizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function generateBlockId(params: {
  courseId: string;
  blockName: string;
}): string {
  const sanitizedBlockName = sanitizeName(params.blockName);
  return `${params.courseId}/${sanitizedBlockName}`;
}

export function generateAuId(params: {
  blockId: string;
  auName: string;
}): string {
  const sanitizedAuName = sanitizeName(params.auName);
  return `${params.blockId}/${sanitizedAuName}`;
}

/** The last two parts of an id, in the characters that the names can give. */
const KEPT_ID = /^[a-z0-9_]*\/[a-z0-9_]*$/;

/**
 * Returns the id of a lesson. A renamed lesson keeps the id it had before, and
 * every other lesson gets its id from its names.
 *
 * @throws When the lesson has a keptId that cannot be the end of an id, because
 * another id would take the credit of its learners away without a word.
 */
export function getLessonId(params: {
  blockId: string;
  au: Pick<CourseAU, 'auName' | 'keptId'>;
}): string {
  const { blockId, au } = params;
  if (au.keptId === undefined) {
    return generateAuId({ blockId, auName: au.auName });
  }
  if (typeof au.keptId !== 'string' || !KEPT_ID.test(au.keptId)) {
    throw new Error(
      `The keptId "${au.keptId}" of the lesson "${au.auName}" in ${RC5_FILENAME} is not allowed. ` +
        'It must be the last two parts of the old id, such as "net/intro". Correct it. ' +
        'If you remove the line, the lesson gets a new id and learners lose their credit for it.',
    );
  }
  // The name of a block never puts a slash into its id, so the id of the course
  // is everything before the last one.
  return `${blockId.slice(0, blockId.lastIndexOf('/'))}/${au.keptId}`;
}

export interface Cmi5IdCollision {
  kind: 'block' | 'unit';
  id: string;
  /** The names of the blocks or units that have the id, in course order. */
  names: string[];
}

/** Returns every id that more than one block or more than one unit has. */
export function findCmi5IdCollisions(
  courseData: CourseData,
): Cmi5IdCollision[] {
  const blockNamesById = new Map<string, string[]>();
  const auNamesById = new Map<string, string[]>();

  const addName = (
    namesById: Map<string, string[]>,
    id: string,
    name: string,
  ) => {
    namesById.set(id, [...(namesById.get(id) ?? []), name]);
  };

  for (const { blockName, aus } of courseData.blocks) {
    const blockId = generateBlockId({
      courseId: courseData.courseId,
      blockName,
    });
    addName(blockNamesById, blockId, blockName);

    for (const au of aus) {
      addName(auNamesById, getLessonId({ blockId, au }), au.auName);
    }
  }

  const toCollisions = (
    kind: Cmi5IdCollision['kind'],
    namesById: Map<string, string[]>,
  ) =>
    [...namesById]
      .filter(([, names]) => names.length > 1)
      .map(([id, names]) => ({ kind, id, names }));

  return [
    ...toCollisions('block', blockNamesById),
    ...toCollisions('unit', auNamesById),
  ];
}

function quoteNames(names: string[]): string {
  return names.map((name) => `"${name}"`).join(' and ');
}

/** Lists the units that have an id, by the block that holds them. */
function findUnits(id: string, { courseId, blocks }: CourseData) {
  return blocks
    .map(({ blockName, aus }) => {
      const blockId = generateBlockId({ courseId, blockName });
      return {
        blockName,
        aus: aus.filter((au) => getLessonId({ blockId, au }) === id),
      };
    })
    .filter(({ aus }) => aus.length > 0);
}

/**
 * Names the units that share an id. Units of different blocks are named with
 * their block, because they can have the same name.
 */
function describeUnitCollision(
  { id, names }: Cmi5IdCollision,
  courseData: CourseData,
): string {
  const unitsByBlock = findUnits(id, courseData);
  if (unitsByBlock.length === 1) return `lessons ${quoteNames(names)}`;

  const lessons = unitsByBlock.flatMap(({ blockName, aus }) =>
    aus.map(({ auName }) => `"${auName}" in block "${blockName}"`),
  );
  return `lessons ${lessons.join(' and ')}`;
}

/**
 * Throws when two units share an id, because they would share one record of
 * progress and credit.
 */
export function checkLessonIds(courseData: CourseData) {
  const unitCollisions = findCmi5IdCollisions(courseData).filter(
    ({ kind }) => kind === 'unit',
  );

  for (const collision of unitCollisions) {
    const units = findUnits(collision.id, courseData);
    const lessons = units.flatMap(({ aus }) => aus);
    const keptId = lessons.find((au) => au.keptId !== undefined)?.keptId;
    if (keptId === undefined) continue;
    const withoutLine = lessons.filter((au) => au.keptId === undefined);
    // Without its line, such a lesson would still have the id. The builder does not
    // check a course before this, so a name can be a number.
    const withLineAndName = units.flatMap(({ blockName, aus }) => {
      const blockId = generateBlockId({
        courseId: courseData.courseId,
        blockName,
      });
      return aus.filter(
        ({ keptId: line, auName }) =>
          line !== undefined &&
          generateAuId({ blockId, auName: String(auName) }) === collision.id,
      );
    });
    throw new Error(
      `The course cannot be built because the ${describeUnitCollision(collision, courseData)} have the same cmi5 id, "${keptId}". ` +
        'Only the author knows which of them learners have taken. ' +
        `To keep the credit of that lesson, remove the line "keptId: ${keptId}" in ${RC5_FILENAME} from every other one. ` +
        (withoutLine.length > 0
          ? `Where there is no such line, as in ${quoteNames(withoutLine.map(({ auName }) => auName))}, change the name in ${RC5_FILENAME} instead. A rename in the editor keeps the id. `
          : '') +
        (withLineAndName.length > 0
          ? `The name of ${quoteNames(withLineAndName.map(({ auName }) => auName))} gives the same id, so change it in ${RC5_FILENAME} too when you remove its line. `
          : '') +
        'A lesson that is changed like this gets a new id and starts without credit.',
    );
  }

  if (unitCollisions.length > 0) {
    const lessons = unitCollisions
      .map((collision) => describeUnitCollision(collision, courseData))
      .join('; ');
    throw new Error(
      `The course cannot be built because some names produce the same cmi5 id: ${lessons}. ` +
        'Rename one of them so that the names differ in the letters a-z or the digits 0-9. ' +
        'Capital letters, spaces and punctuation do not make a name different.',
    );
  }
}

/** Checks the ids of a course. Blocks that share an id only cause a warning. */
function checkCmi5Ids(courseData: CourseData) {
  checkLessonIds(courseData);

  const blockCollisions = findCmi5IdCollisions(courseData).filter(
    ({ kind }) => kind === 'block',
  );
  if (blockCollisions.length > 0) {
    const blocks = blockCollisions
      .map(({ names }) => `blocks ${quoteNames(names)}`)
      .join('; ');
    console.warn(
      `Some blocks of the course have the same cmi5 id: ${blocks}. ` +
        'The course is still built, because every lesson has its own id.',
    );
  }
}

/**
 * Writes what XML needs in every place. The course file is not checked, so the
 * value can be of any type.
 *
 * Nothing else is changed, so that a course keeps the same manifest from one
 * build to the next. A control character is left out, because no XML can hold it
 * and an invisible character is no reason to refuse a course. Half of a surrogate
 * pair becomes the replacement character, as it does in every UTF-8 file.
 */
function escapeXml(value: unknown): string {
  return String(value)
    .replace(/\p{Surrogate}/gu, '\uFFFD')
    .replace(NOT_ALLOWED_IN_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;');
}

/** Writes a value as the text of an element, where "]]>" is not allowed. */
function toXmlText(value: unknown): string {
  return escapeXml(value).replace(/]]>/g, ']]&gt;');
}

/**
 * Writes a value for an attribute in double quotes. Tabs and line breaks stay as
 * they are. A parser reads them as spaces, and an LMS may already know the course
 * by that id.
 */
function toXmlAttribute(value: unknown): string {
  return escapeXml(value).replace(/"/g, '&quot;');
}

/**
 * Writes the folder of a lesson for a link. A character that XML cannot hold or
 * that has a meaning of its own in a link is percent encoded, so that the link
 * still finds the folder.
 */
function toXmlLink(folder: string): string {
  return toXmlText(
    String(folder)
      .replace(/\p{Surrogate}/gu, '\uFFFD')
      .replace(/[%#?]/g, encodeURIComponent)
      .replace(NOT_ALLOWED_IN_XML, encodeURIComponent),
  );
}

export function generateCmi5Xml(courseData: CourseData) {
  checkCourseId(courseData.courseId);
  checkCmi5Ids(courseData);

  let cmi5XmlContent = `<?xml version="1.0" encoding="UTF-8"?>
    <courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
        <course id="${toXmlAttribute(courseData.courseId)}">
            <title>
                <langstring lang="en-US">${toXmlText(courseData.courseTitle.replace('_', ' '))}</langstring>
            </title>
            <description>
                <langstring lang="en-US">${toXmlText(courseData.courseDescription)}</langstring>
            </description>
        </course>`;

  for (const block of courseData.blocks) {
    const blockId = generateBlockId({
      courseId: courseData.courseId,
      blockName: block.blockName,
    });

    cmi5XmlContent += `
            <block id="${toXmlAttribute(blockId)}">
                <title>
                    <langstring lang="en-US">${toXmlText(block.blockName)}</langstring>
                </title>
                <description>
                    <langstring lang="en-US">
                        ${toXmlText(block.blockDescription)}
                    </langstring>
                </description>`;

    for (const au of block.aus) {
      const auId = getLessonId({ blockId, au });

      // Map moveOnCriteria (lowercase) to CMI5 spec format
      // Or use legacy moveOn field if moveOnCriteria is not set
      let moveOnValue = 'CompletedOrPassed'; // Default
      if (au.moveOnCriteria) {
        const moveOnMap: Record<string, string> = {
          completed: 'Completed',
          passed: 'Passed',
          'completed-and-passed': 'CompletedAndPassed',
          'not-applicable': 'NotApplicable',
        };
        moveOnValue = moveOnMap[au.moveOnCriteria] || 'CompletedOrPassed';
      } else if (au.moveOn) {
        // Use legacy moveOn field (already in correct format)
        moveOnValue = au.moveOn;
      }

      cmi5XmlContent += `
                <au id="${toXmlAttribute(auId)}" moveOn="${toXmlAttribute(moveOnValue)}">
                    <title>
                        <langstring lang="en-US">${toXmlText(au.auName)}</langstring>
                    </title>
                    <description>
                        <langstring lang="en-US">${toXmlText(au.auName)}</langstring>
                    </description>
                    <url>compiled_course/blocks/${toXmlLink(getLessonFolder(block.blockName, au))}/index.html</url>
                </au>`;
    }

    cmi5XmlContent += `
            </block>`;
  }

  cmi5XmlContent += '</courseStructure>';

  return cmi5XmlContent;
}
