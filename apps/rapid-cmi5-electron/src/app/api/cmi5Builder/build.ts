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
import { pipeline } from 'stream/promises';
import { codeOf, ifThere } from '../fileSystem/onDisk';
import { replaceWithCopy } from '../fileSystem/replace';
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

/**
 * Packs a folder into a new zip file and settles once that file is closed. A
 * failure removes the file, and a file that was already there is left alone.
 */
async function packFolder(folder: string, zipPath: string) {
  const file = await fs.promises.open(zipPath, 'wx');
  try {
    const archive = archiver('zip', { zlib: { level: 9 } });
    // The archive can report more errors after the first one, which has already
    // ended the pipeline. Without a listener they would stop the app.
    archive.on('error', () => archive.abort());
    // A warning means that a file is missing from the package.
    archive.on('warning', (error) => archive.destroy(error));
    const written = pipeline(archive, file.createWriteStream());
    archive.directory(folder, false);
    await Promise.all([written, archive.finalize()]);
  } catch (error) {
    // Windows cannot remove a file that is still open.
    await file
      .close()
      .finally(() => fs.promises.rm(zipPath, { force: true }))
      .catch((err) => {
        console.warn('Failed to remove the unfinished package', err);
      });
    throw error;
  }
}

/**
 * Copies a finished package to the place the author chose. A package that is
 * already there keeps its bytes until the new one is complete. A failure after
 * that leaves the new one, because another save can have followed.
 */
export async function savePackage(packagePath: string, chosenPath: string) {
  await fs.promises.mkdir(path.dirname(chosenPath), { recursive: true });
  // A link at the chosen place keeps leading to the file that is replaced.
  const target =
    (await ifThere(fs.promises.realpath(chosenPath))) ?? chosenPath;
  let isInPlace = false;
  try {
    await replaceWithCopy(packagePath, target, {
      onDiskLimit: (limit) =>
        console.warn(`The disk of the package does not support: ${limit}`),
      onPlaced: () => {
        isInPlace = true;
      },
    });
  } catch (error) {
    if (!isInPlace) throw error;
    console.warn('Could not have the disk store the new package', error);
    const code = codeOf(error);
    throw new Error(
      `The new package "${path.basename(target)}" is in place, but the disk did not confirm that it is stored${code && ` (${code})`}. Export it again to be sure.`,
    );
  }
}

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
    const { courseData, folder, includeEditor } = readCourseForExport(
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

      await fs.promises.cp(distPath, buildPath, {
        recursive: true,
        filter: (file) =>
          includeEditor || file !== path.join(distPath, 'assets', 'vs'),
      });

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
        await fs.promises.mkdir(path.dirname(outPath), {
          recursive: true,
        });
        await packFolder(buildPath, outPath);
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
