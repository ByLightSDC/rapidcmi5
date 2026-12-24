import fs from 'fs';
import archiver from 'archiver';
import { app } from 'electron';

import {
  FolderStruct,
  FsOperations,
  generateCmi5Xml,
  generateCourseDist,
  readCourseForExport,
} from '@rapid-cmi5/cmi5-build-common';
import { join as joinPosix, relative as relativePosix } from 'path/posix';
import path from 'path';
import { isTemporaryFile } from '../fileSystem/temporaryFiles';
import { assertLinksCanBeCopied } from './courseLinks';

export function getAssetPath(...segments: string[]) {
  if (!app.isPackaged) {
    return path.join(__dirname, 'assets', ...segments);
  }
  return path.join(process.resourcesPath, 'assets', ...segments);
}

const fsOps: FsOperations = {
  readFile: async (path: string, encoding?: string) => {
    const content = await fs.promises.readFile(path);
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
    await fs.promises.writeFile(path, content);
  },
  deleteFolder: async (
    path: string,
    options: { recursive: boolean; force: boolean },
  ) => {
    try {
      await fs.promises.rm(path, options);
    } catch (err) {
      if (!options.force) throw err;
    }
  },
  copy: async (src: string, dest: string, options: { recursive: boolean }) => {
    // A save that is under way has a temporary file beside its target.
    await fs.promises.cp(src, dest, {
      recursive: true,
      // A link in the copy would let the export write to the file it leads to.
      dereference: true,
      filter: async (file) => !(await isTemporaryFile(file)),
    });
  },
  mkdir: async (path: string, options: { recursive: boolean }) => {
    await fs.promises.mkdir(path, options);
  },
};

export class cmi5Builder {
  public async buildZip(
    coursePath: string,
    readFiles: () => Promise<FolderStruct[]>,
    projectName: string,
    courseFolder: string,
    projectPath: string,
  ) {
    const buildRoot = path.join(app.getPath('temp'), 'rapid-cmi5-builds');
    await assertLinksCanBeCopied({
      project: projectPath,
      course: coursePath,
      output: buildRoot,
    });

    const warnings: string[] = [];
    const { courseData, folder } = readCourseForExport(
      await readFiles(),
      courseFolder,
      (message) => warnings.push(message),
    );

    const safeProjectName = path.basename(projectName);
    const buildPath = path.join(
      buildRoot,
      'cmi5',
      'output',
      `${safeProjectName}_${Date.now()}`,
    );
    const outPath = path.join(
      buildRoot,
      'build-output',
      `${safeProjectName}_${Date.now()}`,
    );

    // We always want to cleanup the folders, on any kind of failure

    try {
      const distPath = getAssetPath('cc-cmi5-player-dist');

      await fs.promises.cp(distPath, buildPath, { recursive: true });

      await generateCourseDist(
        coursePath,
        buildPath,
        courseData,
        fsOps,
        joinPosix,
        relativePosix,
        folder,
      );

      const cmi5Xml = generateCmi5Xml(courseData);
      const cmi5Path = path.join(buildPath, 'cmi5.xml');

      await fs.promises.writeFile(cmi5Path, cmi5Xml.trim(), 'utf-8');

      try {
        const archive = archiver('zip', { zlib: { level: 9 } });

        await fs.promises.mkdir(path.dirname(outPath), {
          recursive: true,
        });

        const output = fs.createWriteStream(outPath);
        archive.pipe(output);

        archive.directory(buildPath, false);

        archive.on('warning', function (err: any) {
          if (err.code === 'ENOENT') {
            console.warn('Warning ', err);
          } else {
            throw err;
          }
        });

        archive.on('error', function (err: any) {
          throw err;
        });

        await archive.finalize();
        return { tempPath: outPath, courseData, warnings };
      } catch (err: any) {
        console.error('Failed to return archive', err);
        throw err;
      }
    } finally {
      // Cleanup the files
      try {
        await fs.promises.rm(buildPath, { recursive: true, force: true });
      } catch (err) {
        console.warn('Failed to remove build path', err);
      }
    }
  }
}
