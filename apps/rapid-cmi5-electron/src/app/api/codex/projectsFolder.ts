import fs from 'fs';
import path from 'path';
import { setTimeout as pause } from 'timers/promises';
import { codeOf } from '../fileSystem/onDisk';

/** How long Codex waits for the folder. */
const WAIT_MS = 15_000;

async function prepare(folder: string, notes: string): Promise<void> {
  await fs.promises.mkdir(folder, { recursive: true });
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
 * Prepares the folder of the projects for Codex, once for as long as the app
 * runs. Codex can work without the notes, so a failure is only logged and a
 * slow disk holds it up for a limited time. The next call tries again after a
 * failure.
 */
export function createProjectsFolder(
  folder: string,
  notes: string,
  waitMs = WAIT_MS,
): () => Promise<void> {
  let prepared: Promise<void> | undefined;
  return () =>
    (prepared ??= Promise.race([
      prepare(folder, notes).catch((error) => {
        prepared = undefined;
        console.error('Could not prepare the folder of the projects:', error);
      }),
      pause(waitMs, undefined, { ref: false }),
    ]));
}
