import { Command } from 'commander';
import path from 'path';
import fs from 'fs/promises';
import YAML from 'yaml';
import {
  CourseData,
  FolderStruct,
  generateCourseJson,
  plainPath,
  RC5_FILENAME,
  slideFileFinder,
} from '@rapid-cmi5/cmi5-build-common';
import { getFolderStructureBackend } from '../fileSystem/fileSystem';
import {
  createCourseLinkCheck,
  finishLinks,
  OutsideLinks,
} from '../fileSystem/outsideLinks';
import { generateAllTfJson } from '../build/outputs';

/**
 * Finds the links that lead outside the course folder for RC5.yaml and for the
 * slides, which name the labs.
 */
async function findNeededLinks(tree: FolderStruct[], outside: OutsideLinks) {
  const courseFile = tree.find((node) => node.name === RC5_FILENAME);
  if (!courseFile) return;
  const text = outside.need(RC5_FILENAME)
    ? await outside.read(RC5_FILENAME)
    : courseFile.content;
  try {
    const course = YAML.parse(String(text)) as CourseData;
    const slidePaths = course.blocks
      .flatMap((block) => block.aus)
      .flatMap((au) => au.slides.map((slide) => slide.filepath));
    const findFile = slideFileFinder(tree, slidePaths, courseFile);
    const start = courseFile.id.length - RC5_FILENAME.length;
    for (const slidePath of slidePaths) {
      const file = findFile(slidePath);
      const parts = plainPath(slidePath).split('/');
      // The path starts with a course folder that can have another name here.
      if (file) outside.need(file.id.slice(start));
      else parts.some((_, index) => outside.need(parts.slice(index).join('/')));
    }
  } catch {
    // Reading the course reports what is wrong with its RC5.yaml.
  }
}

export function registerGenerateAuTerraform(program: Command): void {
  program
    .command('generate-au-terraform')
    .description(
      'Generate au -> scenario terraform mappings for multiple courses',
    )
    .argument('<coursesPath>', 'Path to the directory containing courses')
    .argument('<outputPath>', 'Path to output the tf.json file')
    .action(async (coursesPath, outputPath) => {
      const basePath = path.resolve(coursesPath);
      const tfJsonPath = path.resolve(outputPath);

      const dirEntries = await fs.readdir(basePath, { withFileTypes: true });
      const courses: CourseData[] = [];
      const links: OutsideLinks[] = [];
      for (const entry of dirEntries) {
        if (entry.isDirectory()) {
          const courseFolderPath = path.join(basePath, entry.name);

          const outside = new OutsideLinks(courseFolderPath);
          links.push(outside);
          const folderStructure = await getFolderStructureBackend(
            courseFolderPath,
            false,
            await createCourseLinkCheck(courseFolderPath, outside),
          );
          await findNeededLinks(folderStructure, outside);
          if (outside.listNeeded().length > 0) continue;
          const courseData = generateCourseJson(folderStructure);

          if (courseData) {
            courses.push(courseData);
          }
        }
      }
      finishLinks(...links);
      await generateAllTfJson(courses, tfJsonPath);
    });
}
