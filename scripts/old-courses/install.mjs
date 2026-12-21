import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Puts the new set in place of the old one, keeping the old until then. */
export async function replaceFolder(staging, outputFolder) {
  if (!existsSync(outputFolder)) {
    await mkdir(dirname(outputFolder), { recursive: true });
    await rename(staging, outputFolder);
    return;
  }
  const old = `${staging}.old`;
  await rename(outputFolder, old);
  try {
    await rename(staging, outputFolder);
  } catch (error) {
    // The old set goes back in place, and the new one stays in staging.
    await rename(old, outputFolder);
    throw error;
  }
  await rm(old, { recursive: true, force: true });
}
