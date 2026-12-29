import fs from 'fs';
import path from 'path';
import { FolderStruct } from '@rapid-cmi5/cmi5-build-common';

export function contains(folder: string, entry: string): boolean {
  const relative = path.relative(folder, entry);
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

export const getNodeId = (itemPath: string) =>
  itemPath.split('/').slice(2).join('/');

/**
 * Reads a folder with everything below it. A file that cannot be read ends the
 * list of its folder with a message, or the whole read when `failOnError` is set.
 * The check runs for each entry before its content is read, and can throw. It
 * tells whether to read the entry, or gives what to use in its place.
 */
export const getFolderStructureBackend = async (
  dir: string,
  failOnError = false,
  checkEntry?: (entryPath: string) => Promise<boolean | FolderStruct>,
): Promise<FolderStruct[]> => {
  const childItems: FolderStruct[] = [];
  try {
    const items = await fs.promises.readdir(dir);

    for (const item of items) {
      const itemPath = `${dir}/${item}`;
      const checked = checkEntry ? await checkEntry(itemPath) : true;
      if (typeof checked === 'object') childItems.push(checked);
      if (checked !== true) continue;
      const stat = await fs.promises.stat(itemPath);
      const id = getNodeId(itemPath);
      const node: FolderStruct = { id: id, name: item, isBranch: true };

      if (stat.isFile()) {
        node.isBranch = false;

        const content = await fs.promises.readFile(itemPath);
        node.content = content;
      } else if (stat.isDirectory()) {
        node.isBranch = true;

        node.children = await getFolderStructureBackend(
          itemPath,
          failOnError,
          checkEntry,
        );
      }

      childItems.push(node);
    }
  } catch (error) {
    if (failOnError) throw error;
    console.error(`Error reading directory: ${dir}`, error);
  }

  return childItems;
};
