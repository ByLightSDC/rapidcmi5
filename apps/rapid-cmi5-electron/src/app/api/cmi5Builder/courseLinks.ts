import fs from 'fs';
import path from 'path';
import { codeOf, ifThere } from '../fileSystem/onDisk';
import { withoutTemporaryFiles } from '../fileSystem/temporaryFiles';

interface ExportFolders {
  project: string;
  course: string;
  /** The folder that every export writes to. It can be missing. */
  output: string;
  /**
   * What the copy is for. An export can take files from the whole project, and
   * a test in the player only files of the course.
   */
  use?: 'export' | 'test';
}

/** Whether an entry is a folder or lies in it, compared by whole path parts. */
function contains(folder: string, entry: string): boolean {
  const relative = path.relative(folder, entry);
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

/** The place a link leads to, or null when nothing is there. */
async function placeOf(link: string): Promise<string | null> {
  try {
    return await ifThere(fs.promises.realpath(link));
  } catch (error) {
    // Links that only lead to each other lead to no file.
    if (codeOf(error) === 'ELOOP') return null;
    throw error;
  }
}

/**
 * Refuses a course with a link that an export cannot copy as what it points to:
 * one that leads out of the project, to nothing, into the output, or back to a
 * folder around it. A test in the player also refuses one that leads out of the
 * course. Folders behind links are looked through as well. A message
 * names the link as the author sees it in the project.
 */
export async function assertLinksCanBeCopied({
  project,
  course,
  output,
  use = 'export',
}: ExportFolders): Promise<void> {
  const { realpath, readdir } = fs.promises;
  const projectPlace = await realpath(project);
  const outputPlace =
    (await ifThere(realpath(output))) ??
    path.join(
      (await ifThere(realpath(path.dirname(output)))) ?? path.dirname(output),
      path.basename(output),
    );

  const refuse = (entry: string, reason: string) => {
    const name = path.relative(project, entry).split(path.sep).join('/');
    return new Error(
      `The link "${name}" ${reason}, so the course cannot be ${use === 'test' ? 'tested in the player' : 'exported'}. ` +
        'Replace the link with the files themselves, or remove it.',
    );
  };

  const look = async (folder: string, around: string[]): Promise<void> => {
    const place = await placeOf(folder);
    if (place === null) throw refuse(folder, 'leads to a missing file');
    if (contains(outputPlace, place) || contains(place, outputPlace))
      throw refuse(folder, 'leads to the folder that exports are written to');
    if (!contains(projectPlace, place))
      throw refuse(folder, 'leads out of the project');
    if (use === 'test' && !contains(around[0] ?? place, place))
      throw refuse(folder, 'leads out of the course folder');
    if (around.some((folderAround) => contains(place, folderAround)))
      throw refuse(folder, 'leads back to a folder that it is in');

    const stats = await fs.promises.stat(place);
    if (!stats.isDirectory()) return;
    const entries = await withoutTemporaryFiles(
      folder,
      await readdir(folder, { withFileTypes: true }),
      (entry) => entry.name,
    );
    for (const entry of entries) {
      if (entry.isDirectory() || entry.isSymbolicLink())
        await look(path.join(folder, entry.name), [...around, place]);
    }
  };
  await look(course, []);
}
