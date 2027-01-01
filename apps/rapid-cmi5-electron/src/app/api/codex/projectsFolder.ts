import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { setTimeout as pause } from 'timers/promises';
import { codeOf } from '../fileSystem/onDisk';

/** How long Codex waits for the folder and the notes together. */
const WAIT_MS = 15_000;

/**
 * The SHA-256 of each text that an earlier version of the app wrote. Whoever
 * changes the notes has to add the text before the change.
 */
const EARLIER_NOTES = [
  '6d0356cc9ed30c5c1466fccdb10e90cfb71f4396531a168dd1f55ce00d95194b',
  '22c1636c0949f9f6c813bfea6c6973aed7a175f4c28f3016edbad3ebc7a19f24',
];

async function writeNotes(folder: string, notes: string): Promise<void> {
  const file = path.join(folder, 'AGENTS.md');
  try {
    await fs.promises.writeFile(file, notes, { flag: 'wx' });
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') throw error;
    // Notes that the author wrote or changed stay as they are.
    const found = createHash('sha256')
      .update(await fs.promises.readFile(file))
      .digest('hex');
    if (EARLIER_NOTES.includes(found)) await fs.promises.writeFile(file, notes);
  }
}

/**
 * Prepares the folder of the projects for Codex at each start. Codex runs in
 * the folder, so without it the start fails, with a sentence for the author. It
 * can work without the notes, so a failure there is only logged and a slow disk
 * holds it up for a limited time. The notes are written once for as long as the
 * app runs.
 */
export function createProjectsFolder(
  folder: string,
  notes: string,
  waitMs = WAIT_MS,
): () => Promise<void> {
  let written: Promise<void> | undefined;
  return async () => {
    const waited = pause(waitMs, undefined, { ref: false });
    try {
      await Promise.race([
        fs.promises.mkdir(folder, { recursive: true }),
        waited.then(() => {
          throw new Error('The disk took too long to answer.');
        }),
      ]);
    } catch (error) {
      console.error('Could not make the folder of the projects:', error);
      throw new Error(
        `Codex did not start, because the projects folder "${folder}" is not available. Check it, then press Try again.`,
      );
    }
    written ??= writeNotes(folder, notes).catch((error) => {
      written = undefined;
      console.error('Could not write the notes for Codex:', error);
    });
    await Promise.race([written, waited]);
  };
}
