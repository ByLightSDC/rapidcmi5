import path, { basename, join, relative } from 'path';
import fs from 'fs/promises';
import { tmpdir } from 'os';
import {
  FsOperations,
  generateCmi5Xml,
  generateCourseDist,
  generateCourseJson,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';
import { getFolderStructureBackend } from '../fileSystem/fileSystem';
import {
  applyOverrides,
  CourseMeta,
  overrideCourseFile,
} from './courseOverrides';
import { convertFromMkdocs } from './convertFromMkdocs';

export async function buildCmi5(
  inputPath: string,
  outputPath: string,
  overrideData?: CourseMeta,
  convert = false,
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

  const folderStructure = await getFolderStructureBackend(inputPath);
  let courseData;
  let distFolderName;
  let distFolderPath;
  let stagingPath: string | undefined;
  let overriddenCourseFile: { path: string; content: string } | undefined;

  try {
    if (convert) {
      stagingPath = await fs.mkdtemp(join(tmpdir(), 'cmi5-mkdocs-'));
      courseData = await convertFromMkdocs(
        inputPath,
        folderStructure,
        stagingPath,
      );
      distFolderPath = stagingPath;
    } else {
      distFolderName = basename(inputPath);
      distFolderPath = inputPath;
      courseData = generateCourseJson(folderStructure);

      if (courseData && overrideData) {
        overriddenCourseFile = {
          path: join(
            outputPath,
            'compiled_course',
            'blocks',
            distFolderName,
            RC5_FILENAME,
          ),
          content: overrideCourseFile(
            await fs.readFile(join(inputPath, RC5_FILENAME), 'utf8'),
            overrideData,
          ),
        };
      }
    }

    if (!courseData) {
      console.error('❌ Course data was null');
      return null;
    }

    if (overrideData) {
      courseData = applyOverrides(courseData, overrideData);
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
        try {
          await fs.rm(path, options);
        } catch (err) {
          if (!options.force) throw err;
        }
      },
      copy: async (
        src: string,
        dest: string,
        options: { recursive: boolean },
      ) => {
        // A link would be copied as a link, and the changed course would then be
        // written into the author's own files.
        await fs.cp(src, dest, {
          recursive: true,
          dereference: overriddenCourseFile !== undefined,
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
      // The copy is read only when the author's file is, so it is replaced instead
      // of written to.
      await fs.rm(overriddenCourseFile.path);
      await fs.writeFile(
        overriddenCourseFile.path,
        overriddenCourseFile.content,
      );
    }

    const cmi5Xml = generateCmi5Xml(courseData);
    const cmi5Path = path.join(outputPath, 'cmi5.xml');
    await fs.writeFile(cmi5Path, cmi5Xml.trim());

    console.log('✅ cmi5.xml generated at:', cmi5Path);

    return courseData;
  } finally {
    if (stagingPath) {
      await fs.rm(stagingPath, { recursive: true, force: true });
    }
  }
}
