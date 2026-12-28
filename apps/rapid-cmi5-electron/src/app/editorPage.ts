import { dirname, isAbsolute, join, relative, sep } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { rendererAppName, rendererAppPort } from './constants';

/** The editor's file in the packaged app. */
const indexFile = join(__dirname, '..', rendererAppName, 'index.html');

/**
 * The address the app loads the editor from. An unpackaged app loads it from a
 * development server, and a test can name another one in RENDERER_URL. The
 * packaged app loads its own file, whatever the environment says.
 */
export function editorAddress(isPackaged: boolean): string {
  if (!isPackaged)
    return process.env.RENDERER_URL ?? `http://localhost:${rendererAppPort}`;
  // The app can be installed in a folder with a percent sign in its name.
  return pathToFileURL(indexFile).href;
}

/** Whether an address is a page of the editor that the app loads, and not of another site or server. */
export function isEditorPage(address: string, isPackaged: boolean): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  if (!isPackaged) return url.origin === new URL(editorAddress(false)).origin;
  if (url.protocol !== 'file:') return false;
  try {
    return fileURLToPath(url) === indexFile;
  } catch {
    // Node refuses an address that names no file of this computer.
    return false;
  }
}

/** Whether the address of a file is inside the folder of the editor in the packaged app. */
export function isEditorFile(address: string): boolean {
  try {
    const path = relative(dirname(indexFile), fileURLToPath(address));
    return path.split(sep)[0] !== '..' && !isAbsolute(path);
  } catch {
    // Node refuses an address that names no file of this computer.
    return false;
  }
}
