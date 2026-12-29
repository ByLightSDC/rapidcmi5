import path, { basename, join, relative } from 'path';
import fs from 'fs/promises';
import { tmpdir } from 'os';
import {
  CourseData,
  FsOperations,
  generateCmi5Xml,
  generateCourseDist,
  generateCourseJson,
  moveToFolder,
  needsTextEditor,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';
import { getFolderStructureBackend } from '../fileSystem/fileSystem';
import {
  checkOutputFolder,
  createOutputLinkCheck,
} from '../fileSystem/outputLinks';
import {
  createCourseLinkCheck,
  finishLinks,
  OutsideLinks,
  stopForNeededLinks,
} from '../fileSystem/outsideLinks';
import {
  applyOverrides,
  checkOverriddenNames,
  CourseMeta,
  overrideCourseFile,
} from './courseOverrides';
import { convertFromMkdocs } from './convertFromMkdocs';
import { courseFiles } from './courseFiles';
import { zipCmi5 } from './outputs';
import { getRecordedCourse } from './recordedFolder';

interface CourseFile {
  text: string;
  mode: number;
}

/**
 * Reads the author's RC5.yaml with its permissions. Both come from one open file,
 * so they belong together even when the file is replaced meanwhile.
 */
async function readCourseFile(folder: string): Promise<CourseFile> {
  const file = await fs.open(join(folder, RC5_FILENAME), 'r');
  try {
    const { mode } = await file.stat();
    return { text: await file.readFile('utf8'), mode: mode & 0o777 };
  } finally {
    await file.close();
  }
}

/** Replaces the copy of RC5.yaml in a folder of the output. */
async function replaceCourseFile(
  folder: string,
  folderMode: number,
  { text, mode }: CourseFile,
) {
  // The copy of a read only course folder is read only too, and a file can only
  // be replaced in a folder that is writable.
  await fs.chmod(folder, folderMode | 0o300);
  const filePath = join(folder, RC5_FILENAME);
  await fs.rm(filePath);

  // The wx flag refuses a file or link that appeared here after the removal. The
  // file is private until it has the permissions of the author's file, and it gets
  // them before the text.
  const file = await fs.open(filePath, 'wx', 0o600);
  try {
    await file.chmod(mode);
    await file.writeFile(text);
  } finally {
    await file.close();
  }
  await fs.chmod(folder, folderMode);
}

export function zipOutputPath(option: unknown) {
  const file = typeof option === 'string' ? option : 'cmi5-output/cmi5.zip';
  return path.resolve(file);
}

/**
 * The files of a lesson do not depend on its id. The build checks and changes the
 * kept ids later, so the list of files must not do it a first time.
 */
function withoutKeptIds(course: CourseData): CourseData {
  return {
    ...course,
    blocks: course.blocks.map((block) => ({
      ...block,
      aus: block.aus.map(({ keptId: _keptId, ...au }) => au),
    })),
  };
}

export async function buildCmi5(
  inputPath: string,
  outputPath: string,
  overrideData?: CourseMeta,
  convert = false,
  zipPath?: string,
) {
  console.log('📁  Course path:', inputPath);
  console.log('▶️  Dist path (Built CMI5 Player):', outputPath);

  let inputStats;
  try {
    inputStats = await fs.stat(inputPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Course directory does not exist: ${inputPath}`);
    }
    throw error;
  }
  if (!inputStats.isDirectory()) {
    throw new Error(`Course path is not a directory: ${inputPath}`);
  }

  await checkOutputFolder(outputPath, inputPath);

  // A build of an existing course copies the files behind links, so a link to a
  // missing file or to the output has to stop it before the last build is removed.
  const followLinks = !convert;
  const outside = new OutsideLinks(inputPath);
  const checkEntry = followLinks
    ? await createOutputLinkCheck(outputPath, inputPath, outside)
    : await createCourseLinkCheck(inputPath, outside);
  const folderStructure = await getFolderStructureBackend(
    inputPath,
    followLinks,
    checkEntry,
  );
  const courseFileNames = convert
    ? ['mkdocs.yaml', 'mkdocs.yml']
    : [RC5_FILENAME];
  let courseData;
  let missingSlide = false;
  let included: Set<string> | undefined;
  let distFolderName = '';
  let distFolderPath;
  let stagingPath: string | undefined;
  let overriddenCourseFile: CourseFile | undefined;

  try {
    if (convert) {
      stagingPath = await fs.mkdtemp(join(tmpdir(), 'cmi5-mkdocs-'));
      courseData = await convertFromMkdocs(
        inputPath,
        folderStructure,
        stagingPath,
        checkEntry,
        outside,
      );
      distFolderPath = stagingPath;
    } else {
      const courseFile = folderStructure.find(
        (node) => node.name === RC5_FILENAME,
      );
      if (courseFile && outside.need(RC5_FILENAME))
        courseFile.content = await outside.read(RC5_FILENAME);
      const recorded = getRecordedCourse(folderStructure, basename(inputPath));
      if (!recorded) {
        finishLinks(outside);
        console.error('No course file was found');
        return null;
      }
      distFolderName = recorded.folder;
      distFolderPath = inputPath;
      // A generated lesson folder has the overridden name of its block.
      const { courseName, courseTheme } = overrideData ?? {};
      included = await courseFiles(
        folderStructure,
        distFolderName,
        applyOverrides(withoutKeptIds(recorded.course), {
          courseName,
          courseTheme,
        }),
        inputPath,
        outside,
      );
      courseData = generateCourseJson(
        moveToFolder(folderStructure, distFolderName),
        (message) => {
          missingSlide = true;
          console.warn(message);
        },
      );

      if (courseData && overrideData) {
        const courseFile = await readCourseFile(inputPath);
        const text = overrideCourseFile(courseFile.text, overrideData);
        if (text !== courseFile.text) {
          overriddenCourseFile = { ...courseFile, text };
        }
      }
    }

    if (!courseData) {
      console.error('❌ Course data was null');
      return null;
    }

    if (overrideData) {
      const overridden = applyOverrides(courseData, overrideData);
      checkOverriddenNames(courseData, overridden, overrideData);
      courseData = overridden;
    }

    if (stagingPath) {
      await fs.writeFile(
        join(stagingPath, 'RC5.yaml'),
        JSON.stringify(courseData, null, 2),
      );
    }

    const fsOps: FsOperations = {
      readFile: async (path: string, encoding?: string) => {
        const content = await fs.readFile(path);
        if (encoding === 'utf-8') {
          return new TextDecoder().decode(content as Uint8Array);
        }
        return content;
      },
      writeFile: async (
        path: string,
        content: string | Uint8Array,
        encoding?: string,
      ) => {
        await fs.writeFile(path, content);
      },
      deleteFolder: async (
        path: string,
        options: { recursive: boolean; force: boolean },
      ) => {
        await fs.rm(path, options);
      },
      copy: async (
        src: string,
        dest: string,
        options: { recursive: boolean },
      ) => {
        // A link would be copied as a link, and the files of the build would then
        // be written into the author's own files.
        await fs.cp(src, dest, {
          recursive: true,
          dereference: followLinks,
          filter: (file) =>
            included?.has(relative(src, file).split(path.sep).join('/')) ??
            true,
        });
      },
      mkdir: async (path: string, options: { recursive: boolean }) => {
        await fs.mkdir(path, options);
      },
    };
    await generateCourseDist(
      distFolderPath,
      outputPath,
      courseData,
      fsOps,
      join,
      relative,
      distFolderName,
    );

    if (overriddenCourseFile) {
      await replaceCourseFile(
        join(outputPath, 'compiled_course', 'blocks', distFolderName),
        inputStats.mode & 0o7777,
        overriddenCourseFile,
      );
    }

    const cmi5Xml = generateCmi5Xml(courseData);
    const cmi5Path = path.join(outputPath, 'cmi5.xml');
    await fs.writeFile(cmi5Path, cmi5Xml.trim());

    console.log('✅ cmi5.xml generated at:', cmi5Path);

    if (zipPath)
      zipCmi5(outputPath, zipPath, missingSlide || needsTextEditor(courseData));
    return courseData;
  } catch (error) {
    // The text of a course file from outside the course can have any fault. The
    // link itself is what has to be solved first.
    if (courseFileNames.some((name) => outside.find(name)))
      stopForNeededLinks(outside);
    throw error;
  } finally {
    if (stagingPath) {
      await fs.rm(stagingPath, { recursive: true, force: true });
    }
  }
}
