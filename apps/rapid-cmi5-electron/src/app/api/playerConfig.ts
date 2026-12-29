import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { ifThere } from './fileSystem/onDisk';
import { replaceFile, type ReplaceOptions } from './fileSystem/replace';

const fileName = 'player-config.json';

/**
 * Where the preferences for the player are saved. An installation can be
 * read-only, and an update replaces its files, so they are kept with the
 * author's own files.
 */
const savedConfig = () => path.join(app.getPath('userData'), fileName);

/** The text of the saved preferences, or null when the author has saved none. */
export async function readSavedPlayerConfig(): Promise<string | null> {
  try {
    const bytes = await ifThere(fs.promises.readFile(savedConfig()));
    if (bytes === null) return null;
    // The decoder leaves out the mark that some editors begin a file with.
    const text = new TextDecoder().decode(bytes);
    JSON.parse(text);
    return text;
  } catch (error) {
    console.error('Could not read the preferences for the player', error);
    // The installed preferences could name other servers, so they do not step in.
    throw new Error(
      `The preferences for the player cannot be read. Repair or remove the file "${fileName}" in the data folder of the app.`,
    );
  }
}

export async function savePlayerConfig(
  text: string,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
): Promise<void> {
  await replaceFile(savedConfig(), text, { onDiskLimit, mode: 0o600 });
}
