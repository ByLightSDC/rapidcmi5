import fs from 'fs';
import path from 'path';
import { codeOf } from '../fileSystem/onDisk';
import { replaceFile } from '../fileSystem/replace';

/** The two lines of the app's own entry, when the next table or the end follows. */
const ownEntry =
  /(^|\n)\[mcp_servers\.rapidcmi5\]\r?\nurl = "http:\/\/(?:127\.0\.0\.1|localhost):\d+\/mcp"(?:\r?\n|$)(?=\s*(?:\[|$))/;

/**
 * Takes the app's entry out of the text of a Codex settings file. The rest
 * stays as it is, and so does an entry that holds anything more.
 */
export function withoutOldEntry(text: string): string {
  const isOnlyMention = text.split('rapidcmi5').length === 2;
  return isOnlyMention ? text.replace(ownEntry, '$1') : text;
}

/**
 * Removes the app's entry from the Codex settings in the folder of the
 * projects. Codex gets the address of the tools when it starts, and that wins
 * over the file, so nothing depends on this and a failure is only logged.
 */
export async function removeOldEntry(projects: string): Promise<void> {
  const file = path.join(projects, '.codex', 'config.toml');
  try {
    // A link stays, and the file that it leads to is replaced.
    const target = await fs.promises.realpath(file);
    const text = await fs.promises.readFile(target, 'utf-8');
    const rest = withoutOldEntry(text);
    if (rest === text) return;
    await replaceFile(target, rest, {
      onDiskLimit: (limit) => console.warn(`No ${limit} for ${target}`),
    });
  } catch (error) {
    if (codeOf(error) !== 'ENOENT')
      console.warn(`Could not tidy ${file}`, error);
  }
}
