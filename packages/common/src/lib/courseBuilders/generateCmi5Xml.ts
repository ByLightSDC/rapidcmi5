import { CourseData } from '../types';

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

function describeCollisions(collisions: Cmi5IdCollision[]): string {
  return collisions
    .map(({ kind, names }) => {
      const label = kind === 'block' ? 'blocks' : 'lessons';
      return `${label} ${names.map((name) => `"${name}"`).join(' and ')}`;
    })
    .join('; ');
}

/**
 * Throws when two units share an id, because they would share one record of
 * progress and credit. Blocks that share an id only cause a warning.
 */
function checkCmi5Ids(courseData: CourseData) {
  const collisions = findCmi5IdCollisions(courseData);
  const blockCollisions = collisions.filter(({ kind }) => kind === 'block');
  const unitCollisions = collisions.filter(({ kind }) => kind === 'unit');

  if (unitCollisions.length === 0) {
    if (blockCollisions.length > 0) {
      console.warn(
        `Some blocks of the course have the same cmi5 id: ${describeCollisions(blockCollisions)}. ` +
          'The course is still built, because every lesson has its own id.',
      );
    }
    return;
  }

  // Units of different blocks collide only when their blocks share an id.
  // Renaming the block fixes those, so the message names the blocks and the
  // units keep their names.
  const collisionsWithinBlocks = courseData.blocks.flatMap((block) =>
    findCmi5IdCollisions({ ...courseData, blocks: [block] }),
  );
  const collisionsAcrossBlocks = unitCollisions.filter(
    (unit) =>
      !collisionsWithinBlocks.some(
        ({ id, names }) => id === unit.id && names.length === unit.names.length,
      ),
  );
  const blocksToRename = blockCollisions.filter((block) =>
    collisionsAcrossBlocks.some(({ id }) => id.startsWith(`${block.id}/`)),
  );

  throw new Error(
    `The course cannot be built because some names produce the same cmi5 id: ${describeCollisions([...blocksToRename, ...collisionsWithinBlocks])}. ` +
      'Rename one of them so that the names differ in the letters a-z or the digits 0-9. ' +
      'Capital letters, spaces and punctuation do not make a name different.',
  );
}

export function generateCmi5Xml(courseData: CourseData) {
  checkCmi5Ids(courseData);

  let cmi5XmlContent = `<?xml version="1.0" encoding="UTF-8"?>
    <courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
        <course id="${courseData.courseId}">
            <title>
                <langstring lang="en-US">${courseData.courseTitle.replace('_', ' ')}</langstring>
            </title>
            <description>
                <langstring lang="en-US">${courseData.courseDescription}</langstring>
            </description>
        </course>`;

  for (const block of courseData.blocks) {
    const blockId = generateBlockId({
      courseId: courseData.courseId,
      blockName: block.blockName,
    });

    cmi5XmlContent += `
            <block id="${blockId}">
                <title>
                    <langstring lang="en-US">${block.blockName}</langstring>
                </title>
                <description>
                    <langstring lang="en-US">
                        ${block.blockDescription}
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
                <au id="${auId}" moveOn="${moveOnValue}">
                    <title>
                        <langstring lang="en-US">${au.auName}</langstring>
                    </title>
                    <description>
                        <langstring lang="en-US">${au.auName}</langstring>
                    </description>
                    <url>compiled_course/blocks/${au.dirPath}/index.html</url>
                </au>`;
    }

    cmi5XmlContent += `
            </block>`;
  }

  cmi5XmlContent += '</courseStructure>';
  cmi5XmlContent = cmi5XmlContent.replace(/&/g, '&amp;');

  return cmi5XmlContent;
}
