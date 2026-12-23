import fs from 'fs';

export const codeOf = (error: unknown) =>
  (error as NodeJS.ErrnoException | null)?.code ?? '';

/** What a look at the disk finds, or null when nothing is there. */
export async function ifThere<T>(look: Promise<T>): Promise<T | null> {
  try {
    return await look;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return null;
    throw error;
  }
}

/** What is at a path, a link itself included, or null when nothing is. */
export const lstatIfThere = (target: string) =>
  ifThere(fs.promises.lstat(target, { bigint: true }));
