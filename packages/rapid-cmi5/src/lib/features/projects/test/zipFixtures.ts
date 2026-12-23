import {
  crc32,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_MANIFEST_FILENAME,
} from '../archiveChecks';

/** One entry of a crafted ZIP. Every field can be given a value no honest writer uses. */
export interface CraftedEntry {
  name: string;
  content?: string | Uint8Array<ArrayBuffer>;
  /** The compressed bytes, for an entry that is not stored as it is. */
  deflated?: Uint8Array<ArrayBuffer>;
  /** Unix file type and permissions. */
  mode?: number;
  /** The attributes that MS-DOS gives a file. */
  dosAttributes?: number;
  declaredSize?: number;
  /** The checksum of the content, when it is not the right one. */
  checksum?: number;
  /** The name in the header next to the data. */
  localName?: string;
  flags?: number;
}

const encoder = new TextEncoder();
const UTF8_NAME = 0x0800;
const MADE_ON_UNIX = 0x031e;

export function bytesOf(content: string | Uint8Array<ArrayBuffer> = '') {
  return typeof content === 'string' ? encoder.encode(content) : content;
}

function record(length: number, write: (view: DataView) => void) {
  const bytes = new Uint8Array(length);
  write(new DataView(bytes.buffer));
  return bytes;
}

/** Writes a ZIP byte by byte, because a ZIP library cleans or refuses bad names. */
export function craftZip(
  entries: CraftedEntry[],
  end: { count?: number; directoryStart?: number } = {},
  fileName = 'backup.zip',
): File {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const entry of entries) {
    const content = bytesOf(entry.content);
    const packed = entry.deflated ?? content;
    const size = entry.declaredSize ?? content.length;
    const method = entry.deflated ? 8 : 0;
    const checksum = entry.checksum ?? crc32(content);
    const flags = entry.flags ?? UTF8_NAME;
    const name = bytesOf(entry.name);
    const localName = bytesOf(entry.localName ?? entry.name);
    const header = record(30, (view) => {
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, flags, true);
      view.setUint16(8, method, true);
      view.setUint32(14, checksum, true);
      view.setUint32(18, packed.length, true);
      view.setUint32(22, size, true);
      view.setUint16(26, localName.length, true);
    });
    const headerOffset = offset;
    directory.push(
      record(46, (view) => {
        view.setUint32(0, 0x02014b50, true);
        view.setUint16(4, MADE_ON_UNIX, true);
        view.setUint16(6, 20, true);
        view.setUint16(8, flags, true);
        view.setUint16(10, method, true);
        view.setUint32(16, checksum, true);
        view.setUint32(20, packed.length, true);
        view.setUint32(24, size, true);
        view.setUint16(28, name.length, true);
        view.setUint16(38, entry.dosAttributes ?? 0, true);
        view.setUint16(40, entry.mode ?? 0, true);
        view.setUint32(42, headerOffset, true);
      }),
      name,
    );
    parts.push(header, localName, packed);
    offset += header.length + localName.length + packed.length;
  }
  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  const count = end.count ?? entries.length;
  const endRecord = record(22, (view) => {
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, count, true);
    view.setUint16(10, count, true);
    view.setUint32(12, directorySize, true);
    view.setUint32(16, end.directoryStart ?? offset, true);
  });
  return new File([...parts, ...directory, endRecord], fileName, {
    type: 'application/zip',
  });
}

async function hashOf(content: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', content);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function courseYaml({
  courseId = 'https://example.com/network-essentials',
  title = 'Network essentials',
  dirPath = 'network/start',
  filepath = 'network/start/slide-1.md',
  extra = '',
} = {}) {
  return `courseId: ${courseId}
courseTitle: ${title}
blocks:
  - blockName: ${title}
    aus:
      - auName: Start
        dirPath: ${JSON.stringify(dirPath)}
        slides:
          - slideTitle: Slide 1
            filepath: ${JSON.stringify(filepath)}
${extra}`;
}

export type Files = Record<string, string | Uint8Array<ArrayBuffer>>;

export const courseFiles: Files = {
  'network/RC5.yaml': courseYaml(),
  'network/start/slide-1.md': '# Welcome',
  'network/start/Assets/map.png': new Uint8Array([0x89, 0x50, 0, 0xff, 13, 10]),
};

export const historyFiles: Files = {
  '.git/HEAD': 'ref: refs/heads/main\n',
  '.git/refs/heads/main': `${'a'.repeat(40)}\n`,
  '.git/objects/aa/bb': new Uint8Array([1, 2, 3]),
};

export interface BackupOptions {
  root?: string;
  /** Fields of the manifest that replace the right ones. */
  manifest?: Record<string, unknown>;
  /** The whole text of the manifest. */
  manifestText?: string;
  /** Entries the inventory does not list. */
  extraEntries?: CraftedEntry[];
  /** Files the inventory lists and the ZIP does not hold. */
  leaveOut?: string[];
  /** Content that replaces a file after its hash was taken. */
  replace?: Files;
  fileName?: string;
}

/** Writes a backup in the format of this app, right in every part that is not changed. */
export async function craftBackup(
  files: Files = courseFiles,
  options: BackupOptions = {},
): Promise<File> {
  const { root = 'Network essentials', leaveOut = [], replace = {} } = options;
  const inventory = await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      const bytes = bytesOf(content);
      return { path, size: bytes.length, sha256: await hashOf(bytes) };
    }),
  );
  const manifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    projectName: 'Network essentials',
    createdAt: '2026-12-01T10:00:00.000Z',
    appVersion: '1.0.0',
    history: Object.keys(files).some((path) => /^\.(rapid-)?git\//.test(path)),
    inventory,
    excluded: ['Git settings and hooks'],
    ...options.manifest,
  };
  return craftZip(
    [
      {
        name: BACKUP_MANIFEST_FILENAME,
        content: options.manifestText ?? JSON.stringify(manifest),
      },
      { name: `${root}/` },
      ...Object.entries({ ...files, ...replace })
        .filter(([path]) => !leaveOut.includes(path))
        .map(([path, content]) => ({ name: `${root}/${path}`, content })),
      ...(options.extraEntries ?? []),
    ],
    {},
    options.fileName,
  );
}

/** Writes a course package in the layout of the app's own course download. */
export function craftPackage(
  files: Files = courseFiles,
  extraEntries: CraftedEntry[] = [],
): File {
  return craftZip(
    [
      { name: 'cmi5.xml', content: '<courseStructure/>' },
      ...Object.entries(files).map(([path, content]) => ({
        name: `compiled_course/blocks/${path}`,
        content,
      })),
      ...extraEntries,
    ],
    {},
    'course.zip',
  );
}
