import {
  CourseAU,
  CourseData,
  createAuMappingName,
  generateBlockId,
  getLessonId,
} from '@rapid-cmi5/cmi5-build-common';

type TfDict = {
  resource: {
    rangeos_cmi5aumapping: Record<string, any>;
  };
  data: {
    rangeos_scenario: Record<string, any>;
  };
};

/** A lesson that has a lab, and the keys it can have in the Terraform file. */
interface LabLesson {
  course: CourseData;
  au: CourseAU;
  auId: string;
  keys: string[];
}

export function generateAllAuMappings(coursesData: CourseData[]) {
  const tfDict: TfDict = {
    resource: {
      rangeos_cmi5aumapping: {},
    },
    data: {
      rangeos_scenario: {},
    },
  };

  const scenarioKeyMap = new Map<string, number>();
  const lessons = coursesData.flatMap(findLabLessons);
  const keys = chooseKeys(lessons);

  for (const lesson of lessons) {
    addMapping(lesson, keys.get(lesson) as string, tfDict, scenarioKeyMap);
  }

  return tfDict;
}

/** Lists the lessons with a lab. The others have no entry in the file. */
function findLabLessons(course: CourseData): LabLesson[] {
  const { courseId, courseTitle } = course;
  return course.blocks.flatMap(({ blockName, aus }) => {
    const blockId = generateBlockId({ courseId, blockName });
    return aus
      .filter((au) => au.rangeosScenarioUUID || au.rangeosScenarioName)
      .map((au) => {
        const auId = getLessonId({ blockId, au });
        const keys = [createAuMappingName(courseTitle, blockName, au.auName)];
        // A renamed lesson should keep the key of its old names, so that Terraform
        // changes its entry and does not delete it and make it again.
        if (au.keptId !== undefined) {
          const [keptBlock, keptLesson] = au.keptId.split('/');
          keys.unshift(createAuMappingName(courseTitle, keptBlock, keptLesson));
        }
        return { course, au, auId, keys };
      });
  });
}

/**
 * Gives every lesson of the file a key of its own, because an entry with the same
 * key would replace the one before it. A lesson gives its key to another one that
 * needs it when it can have a different key itself.
 *
 * @throws When the lessons cannot all have different keys.
 */
function chooseKeys(lessons: LabLesson[]): Map<LabLesson, string> {
  const owners = new Map<string, LabLesson>();
  const findKey = (first: LabLesson): boolean => {
    const tried = new Set<string>();
    // Every lesson in this list takes its key from the next one. It can hold all
    // lessons of the file, which is too many for a function that calls itself.
    const moves = [{ lesson: first, key: '' }];
    while (moves.length > 0) {
      const move = moves[moves.length - 1];
      const key = move.lesson.keys.find((other) => !tried.has(other));
      if (key === undefined) {
        moves.pop();
        continue;
      }
      tried.add(key);
      move.key = key;
      const owner = owners.get(key);
      if (!owner) {
        for (const { lesson, key: newKey } of moves) owners.set(newKey, lesson);
        return true;
      }
      moves.push({ lesson: owner, key: '' });
    }
    return false;
  };

  // The order of the ids makes the keys the same when lessons change places.
  const byId = [...lessons].sort((a, b) =>
    a.auId < b.auId ? -1 : Number(a.auId > b.auId),
  );
  for (const lesson of byId) {
    if (findKey(lesson)) continue;
    const key = lesson.keys[lesson.keys.length - 1];
    const names = [owners.get(key) as LabLesson, lesson].map(
      ({ au, course }) =>
        `the lesson "${au.auName}" of the course "${course.courseTitle}"`,
    );
    throw new Error(
      `The Terraform file cannot be made, because ${names.join(' and ')} ` +
        `would have the same key, "${key}", and one lab link would replace the other. ` +
        'Rename one of the lessons. Capital letters, spaces and punctuation do not make a key different, ' +
        'and only the first 50 characters of a name and the first 99 of the key count.',
    );
  }
  return new Map([...owners].map(([key, lesson]) => [lesson, key]));
}

function addMapping(
  { course, au, auId }: LabLesson,
  key: string,
  tfDict: TfDict,
  scenarioKeyMap: Map<string, number>,
) {
  const scenarioIdentifier = (au.rangeosScenarioUUID ||
    au.rangeosScenarioName) as string;
  let scenarioIndex = scenarioKeyMap.get(scenarioIdentifier);

  if (scenarioIndex !== undefined) {
    console.log(`Scenario ${scenarioIdentifier} already added to data object`);
  } else {
    scenarioIndex = scenarioKeyMap.size;
    scenarioKeyMap.set(scenarioIdentifier, scenarioIndex);
    tfDict.data.rangeos_scenario[`scenario-${scenarioIndex}`] =
      au.rangeosScenarioUUID
        ? { uuid: au.rangeosScenarioUUID }
        : { name: au.rangeosScenarioName };
  }

  tfDict.resource.rangeos_cmi5aumapping[key] = {
    au_id: auId,
    name: `${course.courseTitle} au: ${au.auName}`.slice(0, 50),
    scenarios: [`\${data.rangeos_scenario.scenario-${scenarioIndex}.uuid}`],
  };
}
