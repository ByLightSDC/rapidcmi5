import fs from 'fs';
import { FolderStruct } from '@rapid-cmi5/cmi5-build-common';

/**
 * Reads a folder with everything below it. A file that cannot be read ends the
 * list of its folder with a message, or the whole read when `failOnError` is set.
 * The check runs for each entry before its content is read, and can throw.
 */
export const getFolderStructureBackend = async (
  dir: string,
  failOnError = false,
  checkEntry?: (entryPath: string) => Promise<boolean>,
): Promise<FolderStruct[]> => {
  const childItems: FolderStruct[] = [];
  try {
    const items = await fs.promises.readdir(dir);

    for (const item of items) {
      const itemPath = `${dir}/${item}`;
      if (checkEntry && !(await checkEntry(itemPath))) continue;
      const stat = await fs.promises.stat(itemPath);
      const id = itemPath.split('/').slice(2).join('/');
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
