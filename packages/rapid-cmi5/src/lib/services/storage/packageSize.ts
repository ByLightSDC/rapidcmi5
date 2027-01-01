/** The files of the player that each lesson of a package gets a copy of. */
export const requiredPlayerFiles = ['index.html', 'cfg.json', 'favicon.ico'];

type PlayerFile = { name: string; packed: number; unpacked: number };

const textEditor = 'assets/vs/';

/**
 * Reads the list at the end of a zip, which holds the size of each file. The
 * files stay packed, so this is quick for a large player.
 */
function listFiles(zip: ArrayBuffer): PlayerFile[] {
  const view = new DataView(zip);
  // The end record has 22 bytes, and a comment can follow it.
  let end = zip.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The player is not a zip file');
  const files: PlayerFile[] = [];
  for (let at = view.getUint32(end + 16, true); at < end; ) {
    if (view.getUint32(at, true) !== 0x02014b50)
      throw new Error('The list of player files is damaged');
    const nameLength = view.getUint16(at + 28, true);
    files.push({
      name: new TextDecoder().decode(new Uint8Array(zip, at + 46, nameLength)),
      packed: view.getUint32(at + 20, true),
      unpacked: view.getUint32(at + 24, true),
    });
    at +=
      46 +
      nameLength +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return files;
}

/**
 * The bytes of a package of the web editor, without building it. The package
 * holds the player and the course as they are. Only the text editor is packed,
 * and it is left out when no slide needs it.
 */
export function getPackageSize({
  player,
  courseBytes,
  lessons,
  includeEditor,
}: {
  player: ArrayBuffer;
  courseBytes: number;
  lessons: number;
  includeEditor: boolean;
}) {
  const files = listFiles(player);
  // The player can lie in a folder of its own inside the zip.
  const [index] = files
    .filter(({ name }) => /(^|\/)index\.html$/.test(name))
    .sort((a, b) => a.name.length - b.name.length);
  const root = index?.name.slice(0, -'index.html'.length) ?? '';
  return files.reduce((total, { name, packed, unpacked }) => {
    const path = name.slice(root.length);
    if (path.startsWith(textEditor))
      return includeEditor ? total + packed : total;
    const copies = requiredPlayerFiles.includes(path) ? lessons : 0;
    return total + unpacked * (1 + copies);
  }, courseBytes);
}
