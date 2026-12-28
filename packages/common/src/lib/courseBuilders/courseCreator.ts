import YAML from 'yaml';

import { getScenarioDirectives } from '../codeValidators/markdownValidator';
import { ScenarioContent } from '../types/activities';
import { RC5_VERSION } from './versions';
import { CourseData } from '../types';
import { RC5_FILENAME } from './courseParser';

export interface FolderStruct {
  id: string;
  name: string;
  children?: FolderStruct[];
  content?: string | Uint8Array;
  isBranch: boolean;
}

/**
 * Reads the course of a folder with the text of its slides. A slide without a
 * file does not stop this, so each one is reported with a sentence to show.
 */
export const generateCourseJson = (
  folderStructure: FolderStruct[],
  reportMissingSlide?: (message: string) => void,
) => {
  // We are just doing one block for now

  const metaFile = folderStructure.find((node) => node.name === RC5_FILENAME);

  if (!metaFile) {
    console.error('No meta file was found');
    return null;
  }

  if (!metaFile?.content) {
    console.error('No content in meta file');
    return null;
  }

  let content: string;

  if (Buffer.isBuffer(metaFile.content)) {
    content = metaFile.content.toString('utf8');
  } else if (typeof metaFile.content === 'string') {
    content = metaFile.content;
  } else {
    console.error(
      'metaFile.content is neither Buffer nor string',
      metaFile.content,
    );
    return null;
  }

  const courseData = YAML.parse(content) as CourseData;

  if (courseData.rc5Version === undefined) courseData.rc5Version = RC5_VERSION;
  return generateCourseFromNav(folderStructure, courseData, reportMissingSlide);
};

function contentToString(content: unknown): string {
  if (!content) return '';
  if (Buffer.isBuffer(content)) return content.toString('utf8');
  if (content instanceof Uint8Array)
    return Buffer.from(content).toString('utf8');
  if (typeof content === 'string') return content;
  if (
    (content as any)?.type === 'Buffer' &&
    Array.isArray((content as any).data)
  ) {
    return Buffer.from((content as any).data).toString('utf8');
  }
  return '';
}

/**
 * generate au json from files
 * @param folderStructure
 * @param courseData
 * @param reportMissingSlide receives a sentence for each slide without a file
 * @returns
 */
export function generateCourseFromNav(
  folderStructure: FolderStruct[],
  courseData: CourseData,
  reportMissingSlide: (message: string) => void = console.warn,
) {
  try {
    // make a flat tree to easily search files
    const flatTree = flattenFolders(folderStructure);
    const slidePaths = new Set(
      courseData.blocks.flatMap((block) =>
        block.aus.flatMap((au) => au.slides.map((slide) => slide.filepath)),
      ),
    );
    for (const block of courseData.blocks) {
      for (const au of block.aus) {
        // This text is not read with the schema, which drops an empty line too.
        if (au.keptId == null || au.keptId === '') delete au.keptId;
        for (const slide of au.slides) {
          // The path of another slide can end with the whole path of this one, so
          // a file that belongs to another slide is never used.
          // Every path ends with an empty path, so a slide without one is skipped.
          // The file can hold any YAML, so the path can also be a number or a list.
          const hasPath =
            typeof slide.filepath === 'string' && slide.filepath.trim() !== '';
          const file = hasPath
            ? (flatTree.find((node) => node.id === slide.filepath) ??
              flatTree.find(
                (node) =>
                  !slidePaths.has(node.id) && node.id.endsWith(slide.filepath),
              ))
            : undefined;
          if (file) {
            slide.content = contentToString(file.content);
          } else {
            reportMissingSlide(
              (hasPath
                ? `The slide file "${slide.filepath}" was not found in the course folder. `
                : 'A slide in RC5.yaml has no file path. ') +
                `The slide "${slide.slideTitle}" ${slide.content ? 'keeps the text saved in RC5.yaml' : 'is empty'}.`,
            );
          }
        }

        let scenarios: ScenarioContent[] = [];
        let teamExerciseConsoles: ScenarioContent[] = [];

        au.slides.map((slide) => {
          //find scenarios
          try {
            scenarios = scenarios.concat(
              getScenarioDirectives(slide.content as string),
            );
          } catch {
            scenarios = [];
          }

          //find team exercise consoles
          try {
            teamExerciseConsoles = teamExerciseConsoles.concat(
              getScenarioDirectives(
                slide.content as string,
                'consoles',
              ) as ScenarioContent[],
            );
          } catch {
            teamExerciseConsoles = [];
          }
        });

        //we only support one scenario
        if (scenarios && scenarios.length > 0) {
          const { uuid, name, promptClass } = scenarios[0] as ScenarioContent;
          au.rangeosScenarioUUID = uuid;
          au.rangeosScenarioName = name;
          au.promptClassId = promptClass;
        }

        //we support multiples, flag sso must be enabled
        au.teamSSOEnabled =
          teamExerciseConsoles && teamExerciseConsoles.length > 0;
      }
    }
    return courseData;
  } catch (err: any) {
    console.error('Could not generate course json');
    throw err;
  }
}

export function flattenFolders(folders: FolderStruct[]): FolderStruct[] {
  const result: FolderStruct[] = [];

  function recurse(folderList: FolderStruct[]) {
    for (const folder of folderList) {
      result.push(folder);
      if (folder.children) {
        recurse(folder.children);
      }
    }
  }

  recurse(folders);
  return result;
}
