import {
  CourseData,
  parseCourseDataYaml,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';
import { basename, dirname, join, normalize } from 'path-browserify';
import {
  COMPILED_COURSE_PREFIX,
  isExcludedAuFile,
  resolveCourseZipPaths,
} from '../../services/course/courseImport';

// Every check here runs before anything is written. The archive is read by this
// file alone, so the names that are checked are the names that are used later.

export interface ArchiveLimits {
  /** Size of the archive file, and of its content once expanded, in bytes. */
  bytes: number;
  entries: number;
  /** Folder and file names in one path. */
  depth: number;
}

/**
 * The limits of Open backup. They do not bind the download of a backup, which
 * only warns. These are starting values until they are measured on both hosts.
 */
export const OPEN_BACKUP_LIMITS: ArchiveLimits = {
  bytes: 500_000_000,
  entries: 50_000,
  depth: 64,
};

export const BACKUP_MANIFEST_FILENAME = 'rapidcmi5-backup.json';
export const BACKUP_FORMAT = 'rapidcmi5-backup';
export const BACKUP_FORMAT_VERSION = 1;

export type ArchiveRefusal =
  | { kind: 'too-large'; limit: keyof ArchiveLimits; allowed: number }
  | { kind: 'not-a-zip' }
  | { kind: 'not-a-backup' }
  | { kind: 'newer-version' }
  | { kind: 'manifest-unreadable' }
  | { kind: 'course-package' }
  | { kind: 'unsafe-name'; entry: string }
  | { kind: 'damaged'; entry?: string }
  | { kind: 'outside-reference'; entry: string }
  | { kind: 'no-course' }
  | { kind: 'course-unreadable' };

export class ArchiveRefusedError extends Error {
  constructor(readonly refusal: ArchiveRefusal) {
    super(`The archive was refused: ${refusal.kind}`);
    this.name = 'ArchiveRefusedError';
  }
}

export interface BackupManifest {
  projectName: string;
  createdAt: string;
  appVersion: string;
  history: boolean;
  inventory: { path: string; size: number; sha256: string }[];
  excluded: string[];
  author?: { name: string; email: string };
  /** Text from the archive. It has to pass the remote URL rules before any use. */
  remote?: string;
}

export interface ArchiveFile {
  /** Path inside the new project or course folder. */
  path: string;
  size: number;
  read: () => Promise<Uint8Array<ArrayBuffer>>;
}

export interface CheckedBackup {
  manifest: BackupManifest;
  files: ArchiveFile[];
  expandedBytes: number;
  courses: { path: string; courseId: string; title: string }[];
  /** Course files the app cannot read. They are restored as they are. */
  unreadableCourses: string[];
}

export interface CheckedCoursePackage {
  files: ArchiveFile[];
  courseData: CourseData;
}

interface ZipEntry {
  name: string;
  nameBytes: Uint8Array;
  segments: string[];
  /** Whether the name ends as the name of a folder does. */
  isDirectory: boolean;
  isMarkedAsDirectory: boolean;
  mode: number;
  encrypted: boolean;
  method: number;
  checksum: number;
  compressedSize: number;
  size: number;
  headerOffset: number;
}

const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_LENGTH = 22;
const CENTRAL_LENGTH = 46;
const LOCAL_LENGTH = 30;
const MAX_COMMENT_LENGTH = 0xffff;
const ZIP64_COUNT = 0xffff;
const ZIP64_VALUE = 0xffffffff;
const STORED = 0;
const DEFLATED = 8;
const FILE_TYPE_MASK = 0o170000;
const REGULAR_FILE = 0o100000;
const DIRECTORY = 0o040000;
const DOS_DIRECTORY = 0x10;

function refuse(refusal: ArchiveRefusal): never {
  throw new ArchiveRefusedError(refusal);
}

async function readBytes(file: Blob, start: number, length: number) {
  return new Uint8Array(await file.slice(start, start + length).arrayBuffer());
}

function viewOf(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Finds the end record, whose comment has to reach exactly to the end of the file. */
function findEndRecord(tail: DataView): number | undefined {
  for (let at = tail.byteLength - END_LENGTH; at >= 0; at--) {
    if (
      tail.getUint32(at, true) === END_SIGNATURE &&
      at + END_LENGTH + tail.getUint16(at + 20, true) === tail.byteLength
    ) {
      return at;
    }
  }
  return undefined;
}

/** Lists the entries from the central directory, without expanding any of them. */
async function listEntries(
  file: Blob,
  limits: ArchiveLimits,
): Promise<ZipEntry[]> {
  // The size comes from the file itself, before any byte of it is read.
  if (file.size > limits.bytes) {
    refuse({ kind: 'too-large', limit: 'bytes', allowed: limits.bytes });
  }
  const tailLength = Math.min(file.size, END_LENGTH + MAX_COMMENT_LENGTH);
  const tailStart = file.size - tailLength;
  const tail = viewOf(await readBytes(file, tailStart, tailLength));
  const end = findEndRecord(tail);
  if (end === undefined) refuse({ kind: 'not-a-zip' });

  const count = tail.getUint16(end + 10, true);
  const directorySize = tail.getUint32(end + 12, true);
  const directoryStart = tail.getUint32(end + 16, true);
  // The highest value of a field announces the ZIP64 format, which is for
  // archives with more entries or bytes than these fields can hold.
  if (count > limits.entries || count === ZIP64_COUNT) {
    refuse({ kind: 'too-large', limit: 'entries', allowed: limits.entries });
  }
  if (directorySize === ZIP64_VALUE || directoryStart === ZIP64_VALUE) {
    refuse({ kind: 'too-large', limit: 'bytes', allowed: limits.bytes });
  }
  const onOtherDisks =
    tail.getUint32(end + 4, true) !== 0 ||
    tail.getUint16(end + 8, true) !== count;
  if (onOtherDisks || directoryStart + directorySize !== tailStart + end) {
    refuse({ kind: 'damaged' });
  }

  const bytes = await readBytes(file, directoryStart, directorySize);
  const view = viewOf(bytes);
  // A decoder that replaces bad bytes could turn two names into one.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const entries: ZipEntry[] = [];
  let expanded = 0;
  let at = 0;
  while (at < bytes.length) {
    if (
      at + CENTRAL_LENGTH > bytes.length ||
      view.getUint32(at, true) !== CENTRAL_SIGNATURE
    ) {
      refuse({ kind: 'damaged' });
    }
    const nameEnd = at + CENTRAL_LENGTH + view.getUint16(at + 28, true);
    const next =
      nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (next > bytes.length) refuse({ kind: 'damaged' });

    const nameBytes = bytes.subarray(at + CENTRAL_LENGTH, nameEnd);
    let name: string;
    try {
      name = decoder.decode(nameBytes);
    } catch {
      refuse({
        kind: 'unsafe-name',
        entry: new TextDecoder().decode(nameBytes),
      });
    }
    const size = view.getUint32(at + 24, true);
    const isDirectory = name.endsWith('/');
    const segments = (isDirectory ? name.slice(0, -1) : name).split('/');

    expanded += size;
    if (expanded > limits.bytes) {
      refuse({ kind: 'too-large', limit: 'bytes', allowed: limits.bytes });
    }
    if (segments.length > limits.depth) {
      refuse({ kind: 'too-large', limit: 'depth', allowed: limits.depth });
    }
    entries.push({
      name,
      nameBytes,
      segments,
      isDirectory,
      isMarkedAsDirectory:
        (view.getUint16(at + 38, true) & DOS_DIRECTORY) !== 0,
      mode: view.getUint16(at + 40, true) & FILE_TYPE_MASK,
      encrypted: (view.getUint16(at + 8, true) & 1) === 1,
      method: view.getUint16(at + 10, true),
      checksum: view.getUint32(at + 16, true),
      compressedSize: view.getUint32(at + 20, true),
      size,
      headerOffset: view.getUint32(at + 42, true),
    });
    // The count in the end record can be wrong, so the entries are counted too.
    if (entries.length > limits.entries) {
      refuse({ kind: 'too-large', limit: 'entries', allowed: limits.entries });
    }
    at = next;
  }
  if (entries.length !== count) refuse({ kind: 'damaged' });
  return entries;
}

/**
 * The name a host may give a file on disk. Windows and macOS ignore case, macOS
 * also ignores how an accent is encoded and some invisible characters, and
 * Windows drops dots and spaces at the end.
 */
function hostName(segment: string) {
  return segment
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFC')
    .replace(/[. ]+$/, '');
}

/**
 * A colon starts a drive letter or a hidden stream on Windows, and a backslash
 * separates folders there. Control characters are refused on every host.
 */
function isForbidden(character: string) {
  return (
    character < ' ' ||
    character === '\u007f' ||
    character === '\\' ||
    character === ':'
  );
}

/** Refuses a name that could leave the new folder. An absolute path has an empty first segment. */
function checkName(entry: ZipEntry) {
  if (
    Array.from(entry.name).some(isForbidden) ||
    // This also covers `.`, `..` and an empty segment.
    entry.segments.some((segment) => hostName(segment) === '')
  ) {
    refuse({ kind: 'unsafe-name', entry: entry.name });
  }
}

/** Refuses links, devices and every other entry that is not a plain file or folder. */
function checkType(entry: ZipEntry) {
  const expected = entry.isDirectory ? DIRECTORY : REGULAR_FILE;
  if (
    (entry.mode !== 0 && entry.mode !== expected) ||
    // Many programs leave the mark off a folder, but none sets it on a file.
    (entry.isMarkedAsDirectory && !entry.isDirectory)
  ) {
    refuse({ kind: 'unsafe-name', entry: entry.name });
  }
  if (entry.isDirectory && entry.size !== 0) {
    refuse({ kind: 'damaged', entry: entry.name });
  }
}

/** A path, with the name of the entry it comes from. */
type NamedPath = Pick<ZipEntry, 'name' | 'segments' | 'isDirectory'>;

interface NameNode {
  spelling: string;
  isFile: boolean;
  children: Map<string, NameNode>;
}

/** Refuses two paths that would be one file or one folder on some host. */
function checkUniqueNames(entries: NamedPath[]) {
  const top = new Map<string, NameNode>();
  const names = new Set<string>();
  for (const entry of entries) {
    if (names.has(entry.name)) {
      refuse({ kind: 'unsafe-name', entry: entry.name });
    }
    names.add(entry.name);
    let siblings = top;
    entry.segments.forEach((segment, index) => {
      const isLast = index === entry.segments.length - 1;
      const isFile = isLast && !entry.isDirectory;
      const key = hostName(segment);
      const known = siblings.get(key);
      if (known && (known.spelling !== segment || known.isFile || isFile)) {
        refuse({ kind: 'unsafe-name', entry: entry.name });
      }
      const node = known ?? { spelling: segment, isFile, children: new Map() };
      siblings.set(key, node);
      siblings = node.children;
    });
  }
}

function checkNames(entries: ZipEntry[]) {
  for (const entry of entries) {
    checkName(entry);
    checkType(entry);
  }
  checkUniqueNames(entries);
}

/**
 * Expands one entry. It stops as soon as the entry gives more than it declared,
 * because the declared sizes are what the size limit was checked against.
 */
async function readEntry(
  file: Blob,
  entry: ZipEntry,
): Promise<Uint8Array<ArrayBuffer>> {
  const damaged: () => never = () =>
    refuse({ kind: 'damaged', entry: entry.name });
  if (entry.encrypted) damaged();

  const header = await readBytes(
    file,
    entry.headerOffset,
    LOCAL_LENGTH + entry.nameBytes.length,
  );
  if (header.length < LOCAL_LENGTH) damaged();
  const view = viewOf(header);
  // Another program reads the name from this header, so the two have to agree.
  if (
    view.getUint32(0, true) !== LOCAL_SIGNATURE ||
    view.getUint16(26, true) !== entry.nameBytes.length ||
    !sameBytes(header.subarray(LOCAL_LENGTH), entry.nameBytes)
  ) {
    damaged();
  }
  const start = entry.headerOffset + header.length + view.getUint16(28, true);
  const packed = await readBytes(file, start, entry.compressedSize);
  if (packed.length !== entry.compressedSize) damaged();

  if (entry.method === STORED) {
    if (packed.length !== entry.size || crc32(packed) !== entry.checksum) {
      damaged();
    }
    return packed;
  }
  if (entry.method !== DEFLATED) damaged();

  const content = new Uint8Array(entry.size);
  let length = 0;
  const reader = new Blob([packed])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  for (;;) {
    const chunk = await reader.read().catch(damaged);
    if (chunk.done) break;
    if (length + chunk.value.length > content.length) {
      // The rest is not expanded. The entry is refused however the stream ends.
      await reader.cancel().catch(damaged);
      damaged();
    }
    content.set(chunk.value, length);
    length += chunk.value.length;
  }
  if (length !== content.length || crc32(content) !== entry.checksum) {
    damaged();
  }
  return content;
}

async function sha256(content: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', content);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value;
});

/** The checksum that a ZIP keeps of the content of each entry. */
export function crc32(content: Uint8Array) {
  let value = 0xffffffff;
  // Going by index is several times faster here than going over the values.
  for (let at = 0; at < content.length; at++) {
    value = CRC_TABLE[(value ^ content[at]) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function isInventoryItem(
  value: unknown,
): value is BackupManifest['inventory'][number] {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    Number.isSafeInteger(value.size) &&
    typeof value.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(value.sha256)
  );
}

function isAuthor(
  value: unknown,
): value is NonNullable<BackupManifest['author']> {
  return isRecord(value) && isText(value.name, 255) && isText(value.email, 255);
}

function parseManifest(content: Uint8Array): BackupManifest {
  const unreadable: () => never = () => refuse({ kind: 'manifest-unreadable' });
  let data: unknown;
  try {
    data = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(content),
    );
  } catch {
    unreadable();
  }
  if (!isRecord(data)) unreadable();
  if (data.format !== BACKUP_FORMAT) refuse({ kind: 'not-a-backup' });
  // A later version may mean something else by the same fields, so none is read.
  if (
    typeof data.formatVersion === 'number' &&
    data.formatVersion > BACKUP_FORMAT_VERSION
  ) {
    refuse({ kind: 'newer-version' });
  }
  const { projectName, createdAt, appVersion, history, inventory } = data;
  const { excluded, author, remote } = data;
  if (
    data.formatVersion !== BACKUP_FORMAT_VERSION ||
    !isText(projectName, 255) ||
    projectName.trim() === '' ||
    !isText(createdAt, 40) ||
    Number.isNaN(Date.parse(createdAt)) ||
    !isText(appVersion, 100) ||
    typeof history !== 'boolean' ||
    !Array.isArray(inventory) ||
    !inventory.every(isInventoryItem) ||
    !Array.isArray(excluded) ||
    !excluded.every((item) => isText(item, 255)) ||
    !(author === undefined || isAuthor(author)) ||
    !(remote === undefined || isText(remote, 2048))
  ) {
    unreadable();
  }
  return {
    projectName,
    createdAt,
    appVersion,
    history,
    inventory,
    excluded,
    author,
    remote,
  };
}

// Windows can also reach these folders by their short names.
const GIT_FOLDER = /^(\.git|\.rapid-git|git~\d+|rapid-~\d+)$/;
const GIT_FOLDER_SPELLINGS = ['.git', '.rapid-git'];

/**
 * Checks one path of a project for Git data. Only objects and refs may be in a
 * backup, never config, hooks, modules or worktrees. `objects/info` can name an
 * object folder outside the project, so it is not allowed either.
 */
function isGitData(path: string): boolean {
  const segments = path.split('/');
  const at = segments.findIndex((segment) =>
    GIT_FOLDER.test(hostName(segment)),
  );
  if (at === -1) return false;

  const [folder, kind, first = ''] = segments;
  const allowed =
    at === 0 &&
    GIT_FOLDER_SPELLINGS.includes(folder) &&
    (segments.length === 2
      ? ['HEAD', 'packed-refs', 'shallow'].includes(kind)
      : kind === 'refs' || (kind === 'objects' && hostName(first) !== 'info'));
  if (!allowed) refuse({ kind: 'damaged', entry: path });
  return true;
}

/** Refuses a ref that names a file outside the refs folder. */
function checkRef(path: string, content: Uint8Array) {
  const [, kind] = path.split('/');
  if (kind !== 'HEAD' && kind !== 'refs') return;
  const text = new TextDecoder().decode(content).trimEnd();
  const isRef =
    /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(text) ||
    (/^ref: refs\/[^\s\\:]+$/.test(text) && !text.includes('..'));
  if (!isRef) refuse({ kind: 'damaged', entry: path });
}

/** Whether a path from course metadata stays inside a folder on every host. */
function staysInside(path: string) {
  // A colon after the first letters is a drive letter or the scheme of a URL.
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return false;
  const resolved = normalize(path.replace(/\\/g, '/'));
  return !resolved.startsWith('/') && resolved.split('/')[0] !== '..';
}

/** Every path that a course file can hold. */
function coursePaths(course: CourseData): string[] {
  const { logo } = course.courseTheme ?? {};
  return [
    logo?.light.relativePath,
    logo?.dark.relativePath,
    ...course.blocks.flatMap((block) =>
      block.aus.flatMap((au) => [
        au.dirPath,
        au.assetsPath,
        ...au.slides.map((slide) => slide.filepath),
      ]),
    ),
  ].filter((path): path is string => !!path);
}

/** Reads a course file with the reader the app itself uses. */
function parseCourse(content: Uint8Array): CourseData | undefined {
  try {
    return parseCourseDataYaml(
      new TextDecoder('utf-8', { fatal: true }).decode(content),
    );
  } catch {
    return undefined;
  }
}

/** Whether some host opens this file when the app asks for the course file. */
function isCourseFile(path: string) {
  return hostName(basename(path)) === hostName(RC5_FILENAME);
}

function isCoursePackage(entries: ZipEntry[]) {
  return (
    entries.some((entry) => entry.name === 'cmi5.xml') &&
    entries.some((entry) => entry.segments[0] === 'compiled_course')
  );
}

/** The one project folder. The manifest stands beside it, so no project file can clash with it. */
function projectRoot(entries: ZipEntry[], manifest: ZipEntry): string {
  const [first, ...others] = new Set(
    entries
      .filter((entry) => entry !== manifest)
      .map((entry) =>
        entry.segments.length > 1 || entry.isDirectory
          ? entry.segments[0]
          : undefined,
      ),
  );
  if (first === undefined || others.length > 0) refuse({ kind: 'damaged' });
  return first;
}

/** Refuses folders that hold no file of the inventory. */
function checkFolders(entries: ZipEntry[], root: string, paths: Set<string>) {
  const folders = new Set<string>([root]);
  for (const path of paths) {
    let folder = dirname(`${root}/${path}`);
    while (!folders.has(folder)) {
      folders.add(folder);
      folder = dirname(folder);
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory && !folders.has(entry.segments.join('/'))) {
      refuse({ kind: 'damaged', entry: entry.name });
    }
  }
}

/**
 * Checks a project backup and reads every file in it once. Nothing is written.
 * A refusal is an `ArchiveRefusedError`. Any other error means that the file
 * itself could not be read.
 */
export async function checkBackup(
  file: Blob,
  {
    limits = OPEN_BACKUP_LIMITS,
    signal,
  }: { limits?: ArchiveLimits; signal?: AbortSignal } = {},
): Promise<CheckedBackup> {
  const entries = await listEntries(file, limits);
  const manifestEntry = entries.find(
    (entry) => entry.name === BACKUP_MANIFEST_FILENAME,
  );
  if (!manifestEntry) {
    refuse({
      kind: isCoursePackage(entries) ? 'course-package' : 'not-a-backup',
    });
  }
  checkNames(entries);

  const manifest = parseManifest(await readEntry(file, manifestEntry));
  const root = projectRoot(entries, manifestEntry);
  const packed = new Map(
    entries
      .filter((entry) => entry !== manifestEntry && !entry.isDirectory)
      .map((entry) => [entry.name.slice(root.length + 1), entry]),
  );
  const listed = new Set(manifest.inventory.map((item) => item.path));
  if (listed.size !== manifest.inventory.length) refuse({ kind: 'damaged' });
  for (const path of packed.keys()) {
    if (!listed.has(path)) refuse({ kind: 'damaged', entry: path });
  }
  checkFolders(entries, root, listed);

  const gitFolders = new Set(
    [...listed].filter(isGitData).map((path) => path.split('/')[0]),
  );
  if (gitFolders.size !== (manifest.history ? 1 : 0)) {
    refuse({ kind: 'damaged' });
  }

  const files: ArchiveFile[] = [];
  const courses: CheckedBackup['courses'] = [];
  const unreadableCourses: string[] = [];
  for (const { path, size, sha256: expected } of manifest.inventory) {
    signal?.throwIfAborted();
    const entry = packed.get(path);
    if (!entry || entry.size !== size) refuse({ kind: 'damaged', entry: path });
    const content = await readEntry(file, entry);
    if ((await sha256(content)) !== expected) {
      refuse({ kind: 'damaged', entry: path });
    }
    files.push({ path, size, read: () => readEntry(file, entry) });

    if (gitFolders.has(path.split('/')[0])) {
      checkRef(path, content);
    } else if (isCourseFile(path)) {
      const course = parseCourse(content);
      if (course && !coursePaths(course).every(staysInside)) {
        refuse({ kind: 'outside-reference', entry: path });
      }
      // Only the exact name is a course on every host.
      if (basename(path) !== RC5_FILENAME) continue;
      if (course) {
        const { courseId, courseTitle: title } = course;
        courses.push({ path, courseId, title });
      } else {
        unreadableCourses.push(path);
      }
    }
  }
  return {
    manifest,
    files,
    expandedBytes: files.reduce((total, { size }) => total + size, 0),
    courses,
    unreadableCourses,
  };
}

/** Whether a mapped path is the course folder or something below it. */
function isInCourseFolder(path: string, courseFolder: string) {
  return staysInside(path) && `${path}/`.startsWith(`${courseFolder}/`);
}

/**
 * Checks a course package for the import into a new course folder, and reads
 * every file that the import uses once. Nothing is written. Only those files
 * are returned, with their paths in the project. The
 * backup limits do not apply to a package, so the caller has to give its own.
 */
export async function checkCoursePackage(
  file: Blob,
  courseFolder: string,
  limits: ArchiveLimits,
): Promise<CheckedCoursePackage> {
  const entries = await listEntries(file, limits);
  if (!isCoursePackage(entries)) refuse({ kind: 'no-course' });
  checkNames(entries);

  const used = entries.filter(
    (entry) =>
      !entry.isDirectory && entry.name.startsWith(`${COMPILED_COURSE_PREFIX}/`),
  );
  const [courseEntry, ...otherCourses] = used.filter((entry) =>
    isCourseFile(entry.name),
  );
  if (!courseEntry || basename(courseEntry.name) !== RC5_FILENAME) {
    refuse({ kind: 'no-course' });
  }
  if (otherCourses.length > 0) refuse({ kind: 'damaged' });
  const courseData = parseCourse(await readEntry(file, courseEntry));
  if (!courseData) refuse({ kind: 'course-unreadable' });

  for (const path of coursePaths(courseData)) {
    // The import replaces the first folder of a path with the new course folder.
    const slash = path.indexOf('/');
    const mapped = join(courseFolder, slash > 0 ? path.slice(slash) : path);
    if (!staysInside(path) || !isInCourseFolder(mapped, courseFolder)) {
      refuse({ kind: 'outside-reference', entry: courseEntry.name });
    }
  }

  const lessonFolders = courseData.blocks.flatMap((block) =>
    block.aus.map((lesson) => lesson.dirPath),
  );
  const kept = used.flatMap((entry) => {
    const paths = resolveCourseZipPaths(entry.name, courseFolder);
    if (!paths || isExcludedAuFile(paths.pathInZip, lessonFolders)) return [];
    if (!isInCourseFolder(paths.pathInRepo, courseFolder)) {
      refuse({ kind: 'unsafe-name', entry: entry.name });
    }
    return [{ entry, path: paths.pathInRepo }];
  });
  // Without their first folder, two entries of the archive can become one file.
  checkUniqueNames(
    kept.map(({ entry, path }) => ({
      name: entry.name,
      segments: path.split('/'),
      isDirectory: false,
    })),
  );
  const files: ArchiveFile[] = [];
  for (const { entry, path } of kept) {
    // One file at a time, so that only one is in memory. The course was read above.
    if (entry !== courseEntry) await readEntry(file, entry);
    files.push({
      path,
      size: entry.size,
      read: () => readEntry(file, entry),
    });
  }
  return { files, courseData };
}
