import { CourseData } from '../types';
import { getLessonFolder } from './lessonFolder';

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

export interface Cmi5IdCollision {
  kind: 'block' | 'unit';
  id: string;
  /** The original names that produce the id, in course order. */
  names: string[];
}

/** Returns every block id and unit id that more than one name produces. */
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

    for (const { auName } of aus) {
      addName(auNamesById, generateAuId({ blockId, auName }), auName);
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

/**
 * Names the units that share an id. Units of different blocks collide only
 * when their blocks share an id, so each of those is named with its block.
 */
function describeUnitCollision(
  { id, names }: Cmi5IdCollision,
  { courseId, blocks }: CourseData,
): string {
  const namesByBlock = blocks
    .map(({ blockName, aus }) => {
      const blockId = generateBlockId({ courseId, blockName });
      return {
        blockName,
        auNames: aus
          .map(({ auName }) => auName)
          .filter((auName) => generateAuId({ blockId, auName }) === id),
      };
    })
    .filter(({ auNames }) => auNames.length > 0);

  if (namesByBlock.length === 1) return `lessons ${quoteNames(names)}`;

  const lessons = namesByBlock.flatMap(({ blockName, auNames }) =>
    auNames.map((auName) => `"${auName}" in block "${blockName}"`),
  );
  return `lessons ${lessons.join(' and ')}`;
}

/**
 * Throws when two units share an id, because they would share one record of
 * progress and credit. Blocks that share an id only cause a warning.
 */
function checkCmi5Ids(courseData: CourseData) {
  const collisions = findCmi5IdCollisions(courseData);
  const blockCollisions = collisions.filter(({ kind }) => kind === 'block');
  const unitCollisions = collisions.filter(({ kind }) => kind === 'unit');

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

/** Every character except the ones that XML 1.0 allows. */
const NOT_ALLOWED_IN_XML =
  /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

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
 * Writes the folder of a lesson for a link. A character that XML cannot hold is
 * percent encoded instead of left out, so that the link still finds the folder.
 */
function toXmlLink(folder: string): string {
  return toXmlText(
    String(folder)
      .replace(/\p{Surrogate}/gu, '\uFFFD')
      .replace(NOT_ALLOWED_IN_XML, encodeURIComponent),
  );
}

export function generateCmi5Xml(courseData: CourseData) {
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
      const auId = generateAuId({ blockId, auName: au.auName });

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
