import fs from 'fs';
import path from 'path';
import { setTimeout as pause } from 'timers/promises';
import { codeOf } from '../fileSystem/onDisk';

/** How long Codex waits for the folder and the notes together. */
const WAIT_MS = 15_000;

async function writeNotes(folder: string, notes: string): Promise<void> {
  try {
    // Notes that are there stay, because the author may have written them. The
    // app has only ever written one text. Whoever changes it has to replace the
    // earlier text where it stands unchanged.
    await fs.promises.writeFile(path.join(folder, 'AGENTS.md'), notes, {
      flag: 'wx',
    });
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') throw error;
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
        `Codex did not start, because the projects folder "${folder}" is not available. Check it, then close this panel and open it again.`,
      );
    }
    written ??= writeNotes(folder, notes).catch((error) => {
      written = undefined;
      console.error('Could not write the notes for Codex:', error);
    });
    await Promise.race([written, waited]);
  };
}
