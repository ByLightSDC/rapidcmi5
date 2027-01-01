/**
 * The contract that every project storage backend has to meet when a save is
 * interrupted. It holds the fixture course, the scenarios and the assertions,
 * and nothing that belongs to one backend: each backend has a harness that
 * seeds the fixture, performs a scenario, fails one storage step at its own
 * lowest layer, reopens the project cold and hands the results to the checks
 * below. The checks return the problems they find, so that each runner can
 * report them with its own assertions.
 */

const encoder = new TextEncoder();

/** The author and time of the fixture's only commit, so its ids are the same on every backend. */
export const fixtureAuthor = {
  name: 'Contract Author',
  email: 'author@example.com',
  timestamp: 1_767_225_600,
  timezoneOffset: 0,
};

export const fixtureBranch = 'main';

/** The time every harness fixes for the save, because the manifest records when it was built. */
export const saveTime = '2026-01-01T00:00:00.000Z';

const course = 'contract';
const lesson = `${course}/intro`;
const images = `${lesson}/Assets/Images`;

/** Paths of the fixture course and of what the scenarios add, relative to the project root. */
export const fixturePaths = {
  manifest: `${course}/RC5.yaml`,
  firstSlide: `${lesson}/opening.md`,
  secondSlide: `${lesson}/closing.md`,
  image: `${images}/diagram.png`,
  imageRenamed: `${images}/Diagram.png`,
  revisedSlide: `${lesson}/revised.md`,
  pastedImage: `${images}/photo.png`,
  newSlide: `${course}/second/slide-1.md`,
  notes: `${course}/notes.md`,
};

function fromHex(hex: string) {
  return Uint8Array.from(hex.match(/../g) ?? [], (byte) =>
    Number.parseInt(byte, 16),
  );
}

// Two images of one pixel each, so that the binary scenarios store bytes that
// are not text.
const redPixel = fromHex(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415478da6338a1a1010002d401193bad5c080000000049454e44ae426082',
);
const bluePixel = fromHex(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415478da63d00838010001e40141267f230b0000000049454e44ae426082',
);

/** The bytes of the image a scenario pastes into a slide. */
export const pastedImage = bluePixel;

interface ManifestSlide {
  title: string;
  file: string;
}

interface ManifestLesson {
  name: string;
  folder: string;
  slides: ManifestSlide[];
  /** Lessons the editor creates carry a theme of their own. */
  themed: boolean;
}

const theme = (indent: string) =>
  ['blockPadding: none', 'contentWidth: none', 'defaultAlignment: left']
    .concat('defaultActivityAlignment: center')
    .map((line) => `${indent}${line}\n`)
    .join('');

/**
 * The manifest exactly as the editor writes it for the fixture course with
 * the given lessons, so that a save rewrites the same bytes when the course
 * structure does not change. The course id ends in a fixed UUID because the
 * editor adds a random one to any id without it.
 */
function courseManifest(lessons: ManifestLesson[]) {
  const listed = lessons
    .map(
      ({ name, folder, slides, themed }) =>
        `      - auName: ${name}
        dirPath: ${course}/${folder}
        slides:
${slides
  .map(
    ({ title, file }) => `          - slideTitle: ${title}
            filepath: ${course}/${folder}/${file}
            content: ""
`,
  )
  .join(
    '',
  )}${themed ? `        lessonTheme:\n${theme('          ')}` : ''}        teamSSOEnabled: false
        ksats: []
`,
    )
    .join('');
  return encoder.encode(`blocks:
  - blockName: ${course}
    aus:
${listed}    blockDescription: ""
courseTheme:
${theme('  ')}gitBranch: ${fixtureBranch}
buildTime: ${saveTime}
courseId: https://example.com/${course}/6f1c2a6e-8a3b-4c1d-9e2f-3a4b5c6d7e8f
courseTitle: ${course}
courseDescription: The course every storage backend is checked with
rc5Version: 0.28.0
`);
}

const introWith = (...slides: ManifestSlide[]): ManifestLesson => ({
  name: 'intro',
  folder: 'intro',
  slides,
  themed: false,
});

const opening = { title: 'Opening', file: 'opening.md' };
const closing = { title: 'Closing', file: 'closing.md' };

/** The working files of the fixture course, which the harness commits once before the first scenario. */
export const fixtureFiles: Record<string, Uint8Array> = {
  [fixturePaths.manifest]: courseManifest([introWith(opening, closing)]),
  // The slide open in the editor is written again by every save, as the
  // editor writes it: without a final line break.
  [fixturePaths.firstSlide]: encoder.encode(
    '# Opening\n\nThe text that was saved before the scenario began.',
  ),
  [fixturePaths.secondSlide]: encoder.encode(
    '# Closing\n\nA neighbour that no scenario touches.\n',
  ),
  [fixturePaths.image]: redPixel,
};

export type ScenarioId =
  | 'slide-edit'
  | 'slide-rename'
  | 'new-lesson'
  | 'image-paste'
  | 'case-rename'
  | 'slide-delete'
  | 'commit'
  | 'commit-unstaged';

export interface Scenario {
  id: ScenarioId;
  /** What the author does, in their words. */
  title: string;
  /** Files the save writes, with the bytes the completed save has to hold exactly. */
  written: Record<string, Uint8Array>;
  /** Files the completed save has to remove. */
  removed: string[];
  /** Whether the completed save stages what it touched in the Git index. */
  stages: boolean;
  /** Whether the save records the commit, which changes HEAD's branch. */
  commits: boolean;
  /**
   * Whether another program has made the changes before the run begins, so that
   * the files are on the disk already and the run changes only the Git data.
   */
  isOnDisk?: boolean;
}

const editedSlide = encoder.encode('# Contract edit\n');

export const scenarios: Record<ScenarioId, Scenario> = {
  'slide-edit': {
    id: 'slide-edit',
    title: 'saving an edit of one slide',
    // The save rewrites the manifest too, with the same bytes.
    written: {
      [fixturePaths.firstSlide]: editedSlide,
      [fixturePaths.manifest]: fixtureFiles[fixturePaths.manifest],
    },
    removed: [],
    stages: true,
    commits: false,
  },
  'slide-rename': {
    id: 'slide-rename',
    title: 'saving a renamed and edited slide',
    // The editor names a slide's file after its title.
    written: {
      [fixturePaths.revisedSlide]: editedSlide,
      [fixturePaths.manifest]: courseManifest([
        introWith({ title: 'Revised', file: 'revised.md' }, closing),
      ]),
    },
    removed: [fixturePaths.firstSlide],
    stages: true,
    commits: false,
  },
  'new-lesson': {
    id: 'new-lesson',
    title: 'saving a new lesson with its first slide',
    // The open slide is written again with the same bytes.
    written: {
      [fixturePaths.firstSlide]: fixtureFiles[fixturePaths.firstSlide],
      [fixturePaths.newSlide]: encoder.encode('# Slide'),
      [fixturePaths.manifest]: courseManifest([
        introWith(opening, closing),
        {
          name: 'Second',
          folder: 'second',
          slides: [{ title: 'Slide 1', file: 'slide-1.md' }],
          themed: true,
        },
      ]),
    },
    removed: [],
    stages: true,
    commits: false,
  },
  'image-paste': {
    id: 'image-paste',
    title: 'pasting an image into a slide',
    written: { [fixturePaths.pastedImage]: pastedImage },
    removed: [],
    stages: true,
    commits: false,
  },
  'case-rename': {
    id: 'case-rename',
    title: 'renaming a file by the case of its name only',
    written: { [fixturePaths.imageRenamed]: redPixel },
    removed: [fixturePaths.image],
    // A rename in the Files view leaves staging to the author.
    stages: false,
    commits: false,
  },
  'slide-delete': {
    id: 'slide-delete',
    title: 'saving the deletion of a slide',
    // The open slide is written again with the same bytes.
    written: {
      [fixturePaths.firstSlide]: fixtureFiles[fixturePaths.firstSlide],
      [fixturePaths.manifest]: courseManifest([introWith(opening)]),
    },
    removed: [fixturePaths.secondSlide],
    stages: true,
    commits: false,
  },
  commit: {
    id: 'commit',
    title: 'saving and committing an edit of one slide',
    written: {
      [fixturePaths.firstSlide]: editedSlide,
      [fixturePaths.manifest]: fixtureFiles[fixturePaths.manifest],
    },
    removed: [],
    stages: true,
    commits: true,
  },
  'commit-unstaged': {
    id: 'commit-unstaged',
    title: 'committing files that no save has staged',
    written: {
      [fixturePaths.firstSlide]: editedSlide,
      [fixturePaths.notes]: encoder.encode('# Notes\n'),
    },
    removed: [fixturePaths.image],
    stages: true,
    commits: true,
    isOnDisk: true,
  },
};

/** The working paths a scenario writes or removes. */
export function touchedPaths(scenario: Scenario) {
  return [...Object.keys(scenario.written), ...scenario.removed];
}

/**
 * Every folder and file under a project root, by path relative to the root.
 * A folder maps to null and a file to its bytes.
 */
export type ProjectFiles = Record<string, Uint8Array | null>;

/**
 * Undoes the zlib compression of a loose Git object. Each harness passes its
 * platform's own, so that the contract needs no imports.
 */
export type Inflate = (bytes: Uint8Array) => Uint8Array;

/** What Git finds in a project, read from its files alone. */
export interface GitState {
  /** The commit HEAD resolves to, or null with the reason in `headDamage`. */
  head: string | null;
  headDamage: string | null;
  /**
   * Each file in the objects folder by its id, or by its path there when it
   * is not named as a loose object, mapped to null when it is whole or to
   * what is wrong with it.
   */
  objects: Record<string, string | null>;
  /** HEAD's commit: its parents and every file of its tree as path and blob id. */
  commit: { parents: string[]; files: Record<string, string> } | null;
}

/** A project as compared by the contract. */
export interface ProjectSnapshot {
  /** Folders map to null and files to their bytes in base64. The Git index is left out here. */
  entries: Record<string, string | null>;
  /**
   * The Git index as path and object id. Its raw bytes are left out of the
   * comparison because they hold file times and inode numbers.
   */
  index: Record<string, string>;
  /**
   * The raw bytes of the index in base64, or null when it is missing. They
   * differ from run to run, so they are compared only within one run, to tell
   * whether its save left the index alone.
   */
  indexBytes: string | null;
  /** Why the index could not be read, or null when it is whole. */
  indexDamage: string | null;
  git: GitState;
}

export function snapshotProject(
  files: ProjectFiles,
  gitDirectory: string,
  inflate: Inflate,
): ProjectSnapshot {
  const indexPath = `${gitDirectory}/index`;
  const entries: Record<string, string | null> = {};
  let index: ReturnType<typeof readGitIndex> = {
    entries: {},
    damage: 'the index is missing',
  };
  let indexBytes: string | null = null;
  for (const path of Object.keys(files).sort()) {
    const bytes = files[path];
    if (path === indexPath && bytes) {
      index = readGitIndex(bytes);
      indexBytes = toBase64(bytes);
    } else entries[path] = bytes ? toBase64(bytes) : null;
  }
  return {
    entries,
    index: index.entries,
    indexBytes,
    indexDamage: index.damage,
    git: readGit(files, gitDirectory, inflate),
  };
}

const decoder = new TextDecoder();

/**
 * Reads the path and object id of each entry of a version 2 or 3 Git index,
 * after checking the checksum at its end, so that a cut or damaged index is
 * reported instead of read in part.
 */
export function readGitIndex(bytes: Uint8Array): {
  entries: Record<string, string>;
  damage: string | null;
} {
  // An empty index says so, and any other is named by the id of its bytes.
  const damaged = (damage: string) => ({
    entries: {},
    damage: bytes.length
      ? `${damage}, at ${gitBlobId(bytes).slice(0, 7)}`
      : damage,
  });
  if (bytes.length < 32) return damaged(`the index has ${bytes.length} bytes`);
  const checksum = hex(bytes.subarray(bytes.length - 20));
  if (sha1(bytes.subarray(0, bytes.length - 20)) !== checksum) {
    return damaged('the checksum of the index does not match its content');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = String.fromCharCode(...bytes.subarray(0, 4));
  const version = view.getUint32(4);
  if (signature !== 'DIRC' || (version !== 2 && version !== 3)) {
    return damaged(`the index has signature ${signature} version ${version}`);
  }
  const entries: Record<string, string> = {};
  const end = bytes.length - 20;
  let offset = 12;
  for (let count = view.getUint32(8); count > 0; count--) {
    if (offset + 62 > end) return damaged('an index entry runs past its end');
    const oid = hex(bytes.subarray(offset + 40, offset + 60));
    const flags = view.getUint16(offset + 60);
    const pathStart = offset + 62 + (flags & 0x4000 ? 2 : 0);
    const pathEnd = bytes.indexOf(0, pathStart);
    if (pathEnd < 0 || pathEnd >= end) {
      return damaged('an index path runs past its end');
    }
    entries[decoder.decode(bytes.subarray(pathStart, pathEnd))] = oid;
    // Version 2 and 3 pad each entry with one to eight zeros to a multiple of eight.
    offset += Math.floor((pathEnd - offset + 8) / 8) * 8;
  }
  return { entries, damage: null };
}

interface GitObject {
  type: string;
  body: Uint8Array;
}

/**
 * Reads one loose object: it has to inflate, carry a header whose size
 * matches its body, and hash to the id it is stored under.
 */
function readObject(
  oid: string,
  bytes: Uint8Array,
  inflate: Inflate,
): GitObject | string {
  if (!bytes.length) return 'is empty';
  let raw: Uint8Array;
  try {
    raw = inflate(bytes);
  } catch {
    return 'does not inflate';
  }
  const end = raw.indexOf(0);
  const header = /^(blob|tree|commit|tag) (\d+)$/.exec(
    decoder.decode(raw.subarray(0, Math.max(end, 0))),
  );
  if (end < 0 || !header) return 'has no object header';
  const size = raw.length - end - 1;
  if (Number(header[2]) !== size) {
    return `holds ${size} bytes where its header says ${header[2]}`;
  }
  const actual = sha1(raw);
  if (actual !== oid) return `hashes to ${actual}`;
  return { type: header[1], body: raw.subarray(end + 1) };
}

/** Every file of a tree as path and blob id, or why the tree cannot be read. */
function treeFiles(
  oid: string,
  objects: Map<string, GitObject>,
  prefix = '',
): Record<string, string> | string {
  const tree = objects.get(oid);
  if (tree?.type !== 'tree') return `tree ${oid} is not a whole tree`;
  const files: Record<string, string> = {};
  const { body } = tree;
  let at = 0;
  while (at < body.length) {
    const space = body.indexOf(0x20, at);
    const end = body.indexOf(0, space);
    if (space < 0 || end < 0 || end + 21 > body.length) {
      return `tree ${oid} has an entry that runs past its end`;
    }
    const mode = decoder.decode(body.subarray(at, space));
    const name = decoder.decode(body.subarray(space + 1, end));
    const id = hex(body.subarray(end + 1, end + 21));
    at = end + 21;
    if (mode === '40000') {
      const inner = treeFiles(id, objects, `${prefix}${name}/`);
      if (typeof inner === 'string') return inner;
      Object.assign(files, inner);
    } else {
      files[`${prefix}${name}`] = id;
    }
  }
  return files;
}

/** Reads the loose objects and resolves HEAD to a commit and its files. */
function readGit(
  files: ProjectFiles,
  gitDirectory: string,
  inflate: Inflate,
): GitState {
  const prefix = `${gitDirectory}/objects/`;
  const objects: GitState['objects'] = {};
  const whole = new Map<string, GitObject>();
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.startsWith(prefix) || bytes === null) continue;
    const inside = path.slice(prefix.length);
    const named = /^([0-9a-f]{2})\/([0-9a-f]{38})$/.exec(inside);
    if (!named) {
      objects[inside] = 'is not named as a loose object';
      continue;
    }
    const oid = named[1] + named[2];
    const object = readObject(oid, bytes, inflate);
    if (typeof object === 'string') {
      objects[oid] = object;
    } else {
      objects[oid] = null;
      whole.set(oid, object);
    }
  }
  const state: GitState = {
    head: null,
    headDamage: null,
    objects,
    commit: null,
  };
  const text = (path: string) => {
    const bytes = files[path];
    return bytes ? decoder.decode(bytes) : null;
  };
  const head = text(`${gitDirectory}/HEAD`);
  if (head === null) return { ...state, headDamage: 'HEAD is missing' };
  const symbolic = /^ref: (\S+)\n?$/.exec(head);
  let oid = head;
  let name = 'HEAD';
  if (symbolic) {
    name = symbolic[1];
    const packed = (text(`${gitDirectory}/packed-refs`) ?? '')
      .split('\n')
      .find((line) => line.endsWith(` ${name}`));
    const ref = text(`${gitDirectory}/${name}`) ?? packed?.slice(0, 40);
    if (ref === undefined)
      return { ...state, headDamage: `${name} is missing` };
    oid = ref;
  }
  if (!/^[0-9a-f]{40}\n?$/.test(oid)) {
    return {
      ...state,
      headDamage: `${name} holds ${JSON.stringify(oid.slice(0, 60))} instead of a commit id`,
    };
  }
  oid = oid.slice(0, 40);
  const commit = whole.get(oid);
  if (commit?.type !== 'commit') {
    return {
      ...state,
      headDamage: `${name} points at ${oid}, which is not a whole commit`,
    };
  }
  const lines = decoder.decode(commit.body).split('\n');
  const tree = lines.find((line) => line.startsWith('tree '))?.slice(5) ?? '';
  const parents = lines
    .filter((line) => line.startsWith('parent '))
    .map((line) => line.slice(7));
  const contents = treeFiles(tree, whole);
  if (typeof contents === 'string') {
    return { ...state, headDamage: `the commit at ${name}: ${contents}` };
  }
  return { ...state, head: oid, commit: { parents, files: contents } };
}

/** The id Git gives a file's bytes. */
export function gitBlobId(bytes: Uint8Array) {
  const header = encoder.encode(`blob ${bytes.length}\0`);
  const object = new Uint8Array(header.length + bytes.length);
  object.set(header);
  object.set(bytes, header.length);
  return sha1(object);
}

function hex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** SHA-1 as Git uses it for object ids and the index checksum, kept here so that the contract needs no imports. */
export function sha1(bytes: Uint8Array) {
  const words = new Uint32Array((((bytes.length + 8) >>> 6) + 1) * 16);
  bytes.forEach((byte, i) => (words[i >>> 2] |= byte << (24 - (i % 4) * 8)));
  words[bytes.length >>> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  words[words.length - 2] = Math.floor((bytes.length * 8) / 2 ** 32);
  words[words.length - 1] = (bytes.length * 8) >>> 0;
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const schedule = new Uint32Array(80);
  const rotate = (value: number, by: number) =>
    ((value << by) | (value >>> (32 - by))) >>> 0;
  for (let block = 0; block < words.length; block += 16) {
    for (let t = 0; t < 80; t++) {
      schedule[t] =
        t < 16
          ? words[block + t]
          : rotate(
              schedule[t - 3] ^
                schedule[t - 8] ^
                schedule[t - 14] ^
                schedule[t - 16],
              1,
            );
    }
    let [a, b, c, d, e] = state;
    for (let t = 0; t < 80; t++) {
      const [f, k] =
        t < 20
          ? [(b & c) | (~b & d), 0x5a827999]
          : t < 40
            ? [b ^ c ^ d, 0x6ed9eba1]
            : t < 60
              ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
              : [b ^ c ^ d, 0xca62c1d6];
      const next = (rotate(a, 5) + f + e + k + schedule[t]) >>> 0;
      [e, d, c, b, a] = [d, c, rotate(b, 30), a, next];
    }
    [a, b, c, d, e].forEach(
      (value, i) => (state[i] = (state[i] + value) >>> 0),
    );
  }
  return state.map((value) => value.toString(16).padStart(8, '0')).join('');
}

function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function describeEntry(entry: string | null | undefined) {
  if (entry === undefined) return 'missing';
  if (entry === null) return 'a folder';
  const binary = atob(entry);
  const text = binary.length > 60 ? binary.slice(0, 60) + '…' : binary;
  return `${binary.length} bytes ${JSON.stringify(text)}`;
}

/**
 * What is at a path, for a problem's subject: nothing, a folder, an empty
 * file, or a file by the short id Git gives its bytes. An expected failure
 * names it, so that a worse loss at the same path is not the expected one.
 */
export function stateOf(entry: string | null | undefined) {
  if (entry === undefined) return 'is missing';
  if (entry === null) return 'is a folder';
  if (entry === '') return 'is empty';
  const bytes = Uint8Array.from(atob(entry), (char) => char.charCodeAt(0));
  return `is at ${gitBlobId(bytes).slice(0, 7)}`;
}

/** Whether a note names the commit of the save and the index that it still has to replace. */
function namesIndexBehind(
  note: string,
  { indexBytes }: ProjectSnapshot,
  after: ProjectSnapshot,
) {
  try {
    const { made } = JSON.parse(atob(note));
    return (
      indexBytes !== null &&
      made.commit === after.git.head &&
      made.index ===
        gitBlobId(
          Uint8Array.from(atob(indexBytes), (char) => char.charCodeAt(0)),
        )
    );
  } catch {
    return false;
  }
}

/**
 * What is at a path, where the copy that a commit keeps beside the index is
 * named by its files, and the note of a commit by the index it names. Their
 * bytes come from file times, which differ from run to run. Any of them that
 * is damaged or holds something else keeps the id of its bytes.
 */
function stateAt(
  path: string,
  snapshot: ProjectSnapshot,
  after: ProjectSnapshot,
) {
  const entry = snapshot.entries[path];
  if (
    entry &&
    path.endsWith('/rapid-commit.json') &&
    namesIndexBehind(entry, snapshot, after)
  )
    return 'names the index that is behind';
  if (!entry || !path.endsWith('/index.next')) return stateOf(entry);
  const { entries, damage } = readGitIndex(
    Uint8Array.from(atob(entry), (char) => char.charCodeAt(0)),
  );
  return !damage && indexText(entries) === indexText(after.index)
    ? 'holds the index of the save'
    : stateOf(entry);
}

function describeIndex(snapshot: ProjectSnapshot, path: string) {
  return snapshot.indexDamage ?? snapshot.index[path] ?? 'nothing';
}

/**
 * One thing a check finds wrong. The subject names what is wrong and the state
 * it was found in, so that an expected failure covers that state alone and any
 * other subject, or the same one in another state, still fails the check.
 */
export interface Problem {
  subject: string;
  text: string;
}

/** What two snapshots hold at a path where they differ. */
function entryDifference(
  path: string,
  actual: ProjectSnapshot,
  expected: ProjectSnapshot,
): Problem {
  return {
    subject: `${path} ${stateAt(path, actual, expected)}`,
    text: `${path} is ${describeEntry(actual.entries[path])} instead of ${describeEntry(expected.entries[path])}`,
  };
}

/** The paths at which two snapshots differ, each with what both hold there. */
export function snapshotDifferences(
  actual: ProjectSnapshot,
  expected: ProjectSnapshot,
): Problem[] {
  const differences: Problem[] = [];
  const paths = new Set([
    ...Object.keys(actual.entries),
    ...Object.keys(expected.entries),
  ]);
  for (const path of [...paths].sort()) {
    if (actual.entries[path] !== expected.entries[path]) {
      differences.push(entryDifference(path, actual, expected));
    }
  }
  if (actual.indexDamage !== expected.indexDamage) {
    differences.push({
      subject: `the index: ${actual.indexDamage ?? 'whole'}`,
      text: `the index reads as ${actual.indexDamage ?? 'whole'} instead of ${expected.indexDamage ?? 'whole'}`,
    });
  }
  const staged = new Set([
    ...Object.keys(actual.index),
    ...Object.keys(expected.index),
  ]);
  for (const path of [...staged].sort()) {
    if (actual.index[path] !== expected.index[path]) {
      differences.push({
        subject: `the index: ${path} at ${describeIndex(actual, path)}`,
        text: `the index holds ${describeIndex(actual, path)} for ${path} instead of ${describeIndex(expected, path)}`,
      });
    }
  }
  return differences;
}

/** The project before the save began and after a save that nothing interrupted. */
export interface Revisions {
  before: ProjectSnapshot;
  after: ProjectSnapshot;
}

function isGitPath(path: string, gitDirectory: string) {
  return path === gitDirectory || path.startsWith(gitDirectory + '/');
}

/** Whether a save moves the branch at this path, which is the one HEAD names and no other. */
function isMovedBranch(scenario: Scenario, path: string, gitDirectory: string) {
  return (
    scenario.commits && path === `${gitDirectory}/refs/heads/${fixtureBranch}`
  );
}

function isGitObject(path: string, gitDirectory: string) {
  return path.startsWith(`${gitDirectory}/objects/`);
}

/** The file in which a backend may note what the editor has staged itself. */
const stagedNote = (gitDirectory: string) =>
  `${gitDirectory}/rapid-staged.json`;

/**
 * The note of a save. It names exactly the files that the save has staged with a
 * change, each with its new content id and with the one of the last commit, and
 * no file once they are committed. All files of the scenarios are plain files.
 */
function expectedNote(
  scenario: Scenario,
  before: ProjectSnapshot,
  isCommitted: boolean,
) {
  const toEntry = (id: string | null) => id && [id, 0o100644];
  const files = [
    ...Object.entries(scenario.written).map(
      ([path, bytes]) => [path, gitBlobId(bytes)] as const,
    ),
    ...scenario.removed.map((path) => [path, null] as const),
  ]
    .map(([path, id]) => [path, id, before.index[path] ?? null] as const)
    .filter(([, id, head]) => id !== head && !isCommitted)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, id, head]) => [path, toEntry(id), toEntry(head)]);
  const note = { version: 1, branch: fixtureBranch, files };
  return toBase64(encoder.encode(JSON.stringify(note)));
}

/**
 * The working paths a save changes: the files the scenario writes or removes,
 * and every folder or file outside Git that differs between the two
 * revisions, such as the folder of a new lesson.
 */
function changedPaths(
  scenario: Scenario,
  { before, after }: Revisions,
  gitDirectory: string,
) {
  const paths = new Set(touchedPaths(scenario));
  for (const path of [
    ...Object.keys(before.entries),
    ...Object.keys(after.entries),
  ]) {
    if (
      !isGitPath(path, gitDirectory) &&
      before.entries[path] !== after.entries[path]
    )
      paths.add(path);
  }
  return [...paths].sort();
}

function indexText(index: ProjectSnapshot['index']) {
  return JSON.stringify(Object.entries(index).sort());
}

function sameIndex(a: ProjectSnapshot, b: ProjectSnapshot) {
  return (
    !a.indexDamage &&
    !b.indexDamage &&
    indexText(a.index) === indexText(b.index)
  );
}

/**
 * Problems with a save that nothing interrupted, read from one cold reopen.
 * The written files hold exactly the scenario's bytes and the removed ones are
 * gone, every other working file and folder is as before, the index holds the
 * new blobs of exactly the touched files and each of them is a whole object,
 * every loose object hashes to its id, the old objects are unchanged, HEAD
 * resolves, and a commit advances the branch from the old commit to one whose
 * tree is the index. A save that does not commit leaves HEAD and the rest of
 * the Git folder as they were. Only a backend that notes what the editor has
 * staged adds that note, and it names exactly the changed files.
 */
export function completedSaveProblems(
  scenario: Scenario,
  { before, after }: Revisions,
  gitDirectory: string,
): string[] {
  const problems: string[] = [];
  const expectEntry = (path: string, expected: string | null | undefined) => {
    if (after.entries[path] !== expected) {
      problems.push(
        `${path} is ${describeEntry(after.entries[path])} instead of ${describeEntry(expected)}`,
      );
    }
  };
  for (const [path, bytes] of Object.entries(scenario.written)) {
    expectEntry(path, toBase64(bytes));
  }
  for (const path of scenario.removed) expectEntry(path, undefined);
  const touched = new Set(touchedPaths(scenario));
  const paths = new Set([
    ...Object.keys(before.entries),
    ...Object.keys(after.entries),
  ]);
  for (const path of [...paths].sort()) {
    if (touched.has(path)) continue;
    if (!isGitPath(path, gitDirectory)) {
      // A folder may appear for a new file and disappear with a removed one.
      const parentOfTouched = [...touched].some((file) =>
        file.startsWith(path + '/'),
      );
      if (!parentOfTouched) expectEntry(path, before.entries[path]);
    } else if (isGitObject(path, gitDirectory)) {
      if (path in before.entries) expectEntry(path, before.entries[path]);
    } else if (path === stagedNote(gitDirectory) && scenario.stages) {
      expectEntry(path, expectedNote(scenario, before, scenario.commits));
    } else if (!isMovedBranch(scenario, path, gitDirectory)) {
      expectEntry(path, before.entries[path]);
    }
  }
  if (!after.entries[fixturePaths.manifest]) {
    problems.push(`${fixturePaths.manifest} is missing`);
  }
  if (after.indexDamage) problems.push(after.indexDamage);
  const staged: Record<string, string> = { ...before.index };
  if (scenario.stages) {
    for (const [path, bytes] of Object.entries(scenario.written)) {
      staged[path] = gitBlobId(bytes);
    }
    for (const path of scenario.removed) delete staged[path];
  }
  for (const path of new Set([
    ...Object.keys(staged),
    ...Object.keys(after.index),
  ])) {
    if (after.index[path] !== staged[path]) {
      problems.push(
        `the index holds ${describeIndex(after, path)} for ${path} instead of ${staged[path] ?? 'nothing'}`,
      );
    }
  }
  for (const [path, oid] of Object.entries(staged)) {
    if (after.git.objects[oid] !== null) {
      problems.push(
        `the blob ${oid} of ${path} is ${after.git.objects[oid] ?? 'missing'}`,
      );
    }
  }
  for (const [id, damage] of Object.entries(after.git.objects)) {
    if (damage) problems.push(`Git object ${id} ${damage}`);
  }
  if (after.git.headDamage) problems.push(after.git.headDamage);
  if (!scenario.commits) {
    if (after.git.head !== before.git.head) {
      problems.push(
        `HEAD moved from ${before.git.head} to ${after.git.head} without a commit`,
      );
    }
  } else if (after.git.head === before.git.head) {
    problems.push('the commit did not advance the branch');
  } else if (after.git.commit) {
    const { parents, files } = after.git.commit;
    if (JSON.stringify(parents) !== JSON.stringify([before.git.head])) {
      problems.push(
        `the new commit has parents ${JSON.stringify(parents)} instead of ${before.git.head}`,
      );
    }
    for (const path of new Set([
      ...Object.keys(files),
      ...Object.keys(staged),
    ])) {
      if (files[path] !== staged[path]) {
        problems.push(
          `the new commit holds ${files[path] ?? 'nothing'} for ${path} instead of ${staged[path] ?? 'nothing'}`,
        );
      }
    }
  }
  return problems;
}

/** The second cold reopen finds the same bytes as the first. */
export function stableReopenProblems(reopened: ProjectSnapshot[]): Problem[] {
  return reopened.slice(1).flatMap((snapshot, i) =>
    snapshotDifferences(snapshot, reopened[0]).map(({ subject, text }) => ({
      subject,
      text: `reopen ${i + 2} differs from reopen 1: ${text}`,
    })),
  );
}

/**
 * Each folder or file the save changes reopens whole: exactly as it was
 * before the save or exactly as the completed save leaves it.
 */
export function wholeProblems(
  scenario: Scenario,
  reopened: ProjectSnapshot[],
  revisions: Revisions,
  gitDirectory: string,
): Problem[] {
  const { before, after } = revisions;
  const paths = changedPaths(scenario, revisions, gitDirectory);
  return reopened.flatMap((snapshot, i) =>
    paths
      .filter(
        (path) =>
          snapshot.entries[path] !== before.entries[path] &&
          snapshot.entries[path] !== after.entries[path],
      )
      .map((path) => ({
        subject: `${path} ${stateOf(snapshot.entries[path])}`,
        text: `reopen ${i + 1} finds ${path} as ${describeEntry(snapshot.entries[path])}, which is neither ${describeEntry(before.entries[path])} from before the save nor ${describeEntry(after.entries[path])} from the save`,
      })),
  );
}

/** The working paths that a save changes and that do not hold what the completed save leaves there. */
function unsavedPaths(
  scenario: Scenario,
  snapshot: ProjectSnapshot,
  revisions: Revisions,
  gitDirectory: string,
) {
  return changedPaths(scenario, revisions, gitDirectory).filter(
    (path) => snapshot.entries[path] !== revisions.after.entries[path],
  );
}

/**
 * Whether a project holds the Git index and the commit the run began with.
 * Staging that was refused must leave every byte of the valid index intact.
 */
function hasOriginalIndexAndHead(
  { before }: ContractRun,
  snapshot: ProjectSnapshot,
) {
  return (
    sameIndex(snapshot, before) &&
    before.indexBytes !== null &&
    snapshot.indexBytes === before.indexBytes &&
    before.git.head !== null &&
    !before.git.headDamage &&
    !snapshot.git.headDamage &&
    snapshot.git.head === before.git.head
  );
}

/**
 * The changed paths that reopen whole, and the index where it matches a
 * revision and the save changes it, all belong to one revision: none is from
 * before the save while another is from the save. HEAD at the save's commit
 * counts as from the save, because it promises the files and the index of that
 * commit. HEAD at the old commit counts for neither, because a save that is
 * stored and not yet committed is one revision too. So is a save that is
 * stored and not yet staged, but only when the author was told so. The subject
 * is the exact mixture. Paths that do not reopen whole, and an index that
 * matches neither revision, are left to their own checks.
 */
export function oneRevisionProblems(
  scenario: Scenario,
  run: ContractRun,
  revisions: Revisions,
  gitDirectory: string,
): Problem[] {
  const { before, after } = revisions;
  const paths = changedPaths(scenario, revisions, gitDirectory).filter(
    (path) => before.entries[path] !== after.entries[path],
  );
  return run.reopened.flatMap((snapshot, i) => {
    if (
      run.receipt?.state === 'unstaged' &&
      hasOriginalIndexAndHead(run, snapshot) &&
      !unsavedPaths(scenario, snapshot, revisions, gitDirectory).length
    )
      return [];
    const sides: string[] = [];
    for (const path of paths) {
      if (snapshot.entries[path] === before.entries[path])
        sides.push(`${path} from before the save`);
      else if (snapshot.entries[path] === after.entries[path])
        sides.push(`${path} from the save`);
    }
    if (!sameIndex(before, after)) {
      if (sameIndex(snapshot, before))
        sides.push('the index from before the save');
      else if (sameIndex(snapshot, after))
        sides.push('the index from the save');
    }
    if (
      before.git.head !== after.git.head &&
      snapshot.git.head === after.git.head
    )
      sides.push('HEAD from the save');
    const fromBefore = sides.filter((side) => side.endsWith('before the save'));
    if (!fromBefore.length || fromBefore.length === sides.length) return [];
    const subject = sides.join(', ');
    return [{ subject, text: `reopen ${i + 1} mixes revisions: ${subject}` }];
  });
}

/**
 * The Git index reopens whole, with a matching checksum, and as a whole
 * matches the index of one revision, also when the save does not change it.
 * The subject names the damage or every entry that differs from before.
 */
export function indexProblems(
  reopened: ProjectSnapshot[],
  { before, after }: Revisions,
): Problem[] {
  return reopened.flatMap((snapshot, i) => {
    if (snapshot.indexDamage) {
      const subject = `the index: ${snapshot.indexDamage}`;
      return [{ subject, text: `reopen ${i + 1}: ${snapshot.indexDamage}` }];
    }
    if (sameIndex(snapshot, before) || sameIndex(snapshot, after)) return [];
    const paths = new Set([
      ...Object.keys(snapshot.index),
      ...Object.keys(before.index),
    ]);
    const changes = [...paths]
      .sort()
      .filter((path) => snapshot.index[path] !== before.index[path])
      .map((path) =>
        snapshot.index[path]
          ? `${path} staged at ${snapshot.index[path].slice(0, 7)}`
          : `${path} unstaged`,
      );
    const subject = `an index from neither revision: ${changes.join(', ')}`;
    return [{ subject, text: `reopen ${i + 1} finds ${subject}` }];
  });
}

/**
 * Everything the save does not change reopens as it was, and nothing appears
 * beside it: every working folder and file and every file of the Git folder
 * other than the index, the objects and, when the scenario commits, the branch
 * it moves, which the index and Git checks cover.
 */
export function untouchedProblems(
  scenario: Scenario,
  reopened: ProjectSnapshot[],
  revisions: Revisions,
  gitDirectory: string,
): Problem[] {
  const { before, after } = revisions;
  const changed = new Set(changedPaths(scenario, revisions, gitDirectory));
  // The note is written just before the index and again after a commit, so it
  // can name the staged files already, or be the one of the completed save. A
  // note that is cut short is still a problem.
  const stagedFiles = expectedNote(scenario, before, false);
  const isNewNote = (path: string, snapshot: ProjectSnapshot) =>
    path === stagedNote(gitDirectory) &&
    scenario.stages &&
    [stagedFiles, after.entries[path]].includes(snapshot.entries[path]);
  return reopened.flatMap((snapshot, i) =>
    [
      ...new Set([
        ...Object.keys(before.entries),
        ...Object.keys(snapshot.entries),
      ]),
    ]
      .sort()
      .filter(
        (path) =>
          !changed.has(path) &&
          !isGitObject(path, gitDirectory) &&
          !isMovedBranch(scenario, path, gitDirectory) &&
          !isNewNote(path, snapshot) &&
          snapshot.entries[path] !== before.entries[path],
      )
      .map((path) => ({
        subject: `${path} ${stateAt(path, snapshot, after)}`,
        text: `reopen ${i + 1} finds ${path} as ${describeEntry(snapshot.entries[path])} instead of ${describeEntry(before.entries[path])}`,
      })),
  );
}

/**
 * Git reopens consistent: HEAD resolves to the old commit or to the commit
 * the completed save makes, the old objects are unchanged, every new object
 * is whole and one the completed save writes, and every staged blob is a
 * whole object. The subject is HEAD, an object or a staged path, each with the
 * state it was found in.
 */
export function gitProblems(
  reopened: ProjectSnapshot[],
  { before, after }: Revisions,
  gitDirectory: string,
): Problem[] {
  const prefix = `${gitDirectory}/objects/`;
  return reopened.flatMap((snapshot, i) => {
    const problems: Problem[] = [];
    const reopen = `reopen ${i + 1}`;
    const { git } = snapshot;
    if (git.headDamage) {
      problems.push({
        subject: `HEAD: ${git.headDamage}`,
        text: `${reopen}: ${git.headDamage}`,
      });
    } else if (git.head !== before.git.head && git.head !== after.git.head) {
      problems.push({
        subject: `HEAD at ${git.head}`,
        text: `${reopen} finds HEAD at ${git.head}, which is neither ${before.git.head} nor ${after.git.head}`,
      });
    }
    for (const path of Object.keys(before.entries)) {
      if (
        path.startsWith(prefix) &&
        before.entries[path] !== null &&
        snapshot.entries[path] !== before.entries[path]
      ) {
        problems.push({
          subject: `object ${path.slice(prefix.length).replace('/', '')} ${stateOf(snapshot.entries[path])}`,
          text: `${reopen} finds the old object ${path} as ${describeEntry(snapshot.entries[path])}`,
        });
      }
    }
    for (const [id, damage] of Object.entries(git.objects)) {
      if (id in before.git.objects) continue;
      const file = /^[0-9a-f]{40}$/.test(id)
        ? `${id.slice(0, 2)}/${id.slice(2)}`
        : id;
      const subject = `object ${id} ${stateOf(snapshot.entries[prefix + file])}`;
      if (damage) {
        problems.push({
          subject,
          text: `${reopen} finds Git object ${id}, which ${damage}`,
        });
      } else if (!(id in after.git.objects)) {
        problems.push({
          subject,
          text: `${reopen} finds Git object ${id}, which the completed save does not write`,
        });
      }
    }
    for (const [path, oid] of Object.entries(snapshot.index)) {
      if (git.objects[oid] !== null) {
        problems.push({
          subject: `staged ${path} at ${oid.slice(0, 7)}, which ${git.objects[oid] ?? 'is missing'}`,
          text: `${reopen} finds ${path} staged at ${oid}, which ${git.objects[oid] ?? 'is missing'}`,
        });
      }
    }
    return problems;
  });
}

/**
 * What the author was told when the save settled. `unstaged` means that the
 * files are saved and that only staging them failed. A cold reopen cannot show
 * the next Save, so the editor's own tests cover that it stages the files.
 */
export interface SaveReceipt {
  state: 'saved' | 'unstaged' | 'staging-uncertain' | 'failed';
  message: string;
}

/**
 * The receipt of a save that ended with this message in the Save Files dialog.
 * The reason that follows the opening words differs from backend to backend.
 */
export function dialogFailure(message: string): SaveReceipt {
  if (
    message.startsWith(
      'Your files are saved. Could not confirm which files were staged in Git.',
    )
  ) {
    return { state: 'staging-uncertain', message };
  }
  const unstaged = message.startsWith(
    'Your files are saved, but not staged in Git. ',
  );
  return { state: unstaged ? 'unstaged' : 'failed', message };
}

/**
 * A save may only be reported as saved when every cold reopen holds the saved
 * revision, and as unstaged when every cold reopen holds the files of that
 * revision beside the original index and HEAD. Uncertain staging promises
 * the same saved files without claiming anything about the index.
 */
export function receiptProblems(
  scenario: Scenario,
  run: ContractRun,
  revisions: Revisions,
  gitDirectory: string,
): Problem[] {
  const { receipt, reopened } = run;
  if (!receipt || receipt.state === 'failed') return [];
  const { after } = revisions;
  return reopened.flatMap((snapshot, i) => {
    const problems =
      receipt.state === 'saved'
        ? snapshotDifferences(snapshot, after)
        : unsavedPaths(scenario, snapshot, revisions, gitDirectory).map(
            (path) => entryDifference(path, snapshot, after),
          );
    if (
      receipt.state === 'unstaged' &&
      !problems.length &&
      !hasOriginalIndexAndHead(run, snapshot)
    ) {
      const subject =
        'the original index or HEAD is missing, damaged or changed';
      problems.push({ subject, text: subject });
    }
    return problems.map(({ subject, text }) => ({
      subject,
      text: `the author was told "${receipt.message}", but reopen ${i + 1} finds ${text}`,
    }));
  });
}

/**
 * One step a backend takes to store a save: a database transaction, a file
 * call or a handle call. `open` and `commit` are the start and end of a
 * writable stream, whose bytes replace the file only when it is committed.
 * `sync` asks the disk to keep what was written to a file or a folder.
 */
export interface StorageStep {
  action:
    | 'truncate'
    | 'write'
    | 'listing'
    | 'metadata'
    | 'delete'
    | 'rename'
    | 'link'
    | 'sync'
    | 'open'
    | 'commit';
  /** What the step changes, and for a rename or a link the path it makes. */
  path: string;
  /** For a rename or a link, the path it moves or links from. */
  from?: string;
  /**
   * A write or a cut held in an open stream, which reaches storage only when
   * the stream is committed.
   */
  buffered?: boolean;
  /** Set on the step that a run refused. */
  refused?: boolean;
  /**
   * What the step asks of the storage, each request with what it changes and
   * the size of what it stores, where the harness can tell. Two steps of one
   * name are the same step only when they ask for the same.
   */
  requests?: string[];
}

/** Names a step by its action and path. */
export function describeStep({ action, path, from }: StorageStep) {
  return from === undefined
    ? `${action} ${path}`
    : `${action} ${from} to ${path}`;
}

/**
 * Where a harness interrupts a save: at the step with this name, the given
 * time that a step of that name comes in the save, counted from one. Steps
 * are found by name and not by place, because Git writes the objects of
 * several files at once and their order differs from run to run. `refuse`
 * has the backend's own storage layer refuse the step, so that none of it is
 * kept. `kill` ends the page or process right after the step, with no unload
 * and no further storage call.
 */
export interface Injection {
  how: 'refuse' | 'kill';
  step: string;
  occurrence: number;
}

/** Each step with its name and the time a step of that name comes in the list. */
export function numberSteps(steps: StorageStep[]) {
  const seen = new Map<string, number>();
  return steps.map((step) => {
    const name = describeStep(step);
    const occurrence = (seen.get(name) ?? 0) + 1;
    seen.set(name, occurrence);
    return { step, name, occurrence };
  });
}

/** The name a step goes by in a matrix: its own name and its occurrence. */
export function stepName({
  step,
  occurrence,
}: Pick<Injection, 'step' | 'occurrence'>) {
  return `${step} #${occurrence}`;
}

export function pointName(injection: Injection) {
  return `${injection.how === 'refuse' ? 'refusing' : 'killing after'} ${stepName(injection)}`;
}

export function parsePoint(name: string): Injection {
  const parsed = /^(refusing|killing after) (.+) #(\d+)$/.exec(name);
  if (!parsed) throw new Error(`"${name}" does not name an injection.`);
  return {
    how: parsed[1] === 'refusing' ? 'refuse' : 'kill',
    step: parsed[2],
    occurrence: Number(parsed[3]),
  };
}

/**
 * The injections a backend has to run for a scenario, from the steps of a
 * save that nothing interrupted. Every step that changes storage is refused,
 * each Git object and each repeated write of a file at its own occurrence,
 * and the first step on each path is refused too, even when it only opens a
 * stream. A hard kill follows every step whose change reaches storage when it
 * completes, which leaves out opening a stream and the bytes held in it.
 */
export function requiredInjections(steps: StorageStep[]): Injection[] {
  const seen = new Set<string>();
  return numberSteps(steps).flatMap(({ step, name, occurrence }) => {
    const first = !seen.has(step.path);
    seen.add(step.path);
    if (step.from) seen.add(step.from);
    const point = { step: name, occurrence };
    const injections: Injection[] = [];
    if (step.action !== 'open' || first)
      injections.push({ how: 'refuse', ...point });
    if (step.action !== 'open' && !step.buffered)
      injections.push({ how: 'kill', ...point });
    return injections;
  });
}

/** The names that begin the Git check's subjects for one loose object and for the swap file beside it. */
export function objectSubjects(file: string) {
  return {
    object: `object ${file.replace('/', '')}`,
    swap: `object ${file}.crswap`,
  };
}

/** The loose object a path names, as its folder and file name, or null for any other path. */
function objectFile(path: string, gitDirectory: string) {
  const prefix = `${gitDirectory}/objects/`;
  const file = path.startsWith(prefix) ? path.slice(prefix.length) : '';
  return /^[0-9a-f]{2}\/[0-9a-f]{38}$/.test(file) ? file : null;
}

/** Every Git object that the steps named by a matrix's points write, each once. */
export function savedObjects(points: string[], gitDirectory: string) {
  const files = points.flatMap(
    (name) =>
      objectFile(parsePoint(name).step.replace(/^\S+ /, ''), gitDirectory) ??
      [],
  );
  return [...new Set(files)].sort();
}

/** Only the refused stream can clean up its own unpublished loose object. */
function objectCleanup(steps: StorageStep[], gitDirectory: string) {
  const newObjects = new Set<string>();
  const cleaned = new Set<number>();
  let refused: string | undefined;
  for (const [i, step] of steps.entries()) {
    const { action, path } = step;
    if (!objectFile(path, gitDirectory)) continue;
    if (step.refused) {
      if (newObjects.has(path) && (action === 'write' || action === 'commit'))
        refused = path;
      continue;
    }
    if (step.buffered) continue;
    if (action === 'listing') newObjects.add(path);
    if (action === 'commit' || action === 'write') newObjects.delete(path);
    if (action === 'delete' && newObjects.delete(path) && refused === path) {
      cleaned.add(i);
      refused = undefined;
    }
  }
  return cleaned;
}

/**
 * The damage that a run's own steps left, by the name of what they damaged:
 * each Git object the run started and stopped before its bytes were published
 * and, apart from it, each swap file a kill left. Each maps to the subject the
 * Git check gives it, with the state those steps leave, so that any other
 * state is not the expected loss. Git writes objects at once, so which of them
 * an interruption cuts short is up to the run, and only its steps tell. A
 * started object is empty. A write that is buffered publishes nothing, and a
 * refused step changed nothing. Chromium keeps the bytes of an open stream in
 * a swap file beside the object, which is empty until they are written, and
 * removes it when the stream ends, which a kill never lets happen.
 */
export function cutShortObjects(
  steps: StorageStep[],
  how: Injection['how'],
  after: ProjectSnapshot,
  gitDirectory: string,
): Map<string, string> {
  const started = new Map<string, string>();
  const open = new Map<string, string>();
  const cleaned = objectCleanup(steps, gitDirectory);
  for (const [i, step] of steps.entries()) {
    const { action, path, buffered, refused } = step;
    const file = objectFile(path, gitDirectory);
    if (refused || !file) continue;
    const { object, swap } = objectSubjects(file);
    if (action === 'open') open.set(swap, `${swap} ${stateOf('')}`);
    if (action === 'write' && open.has(swap))
      open.set(swap, `${swap} ${stateOf(after.entries[path])}`);
    if (action === 'commit') open.delete(swap);
    if (buffered) continue;
    if (action === 'listing' || action === 'truncate')
      started.set(object, `${object} ${stateOf('')}`);
    if (
      action === 'write' ||
      action === 'commit' ||
      (how === 'refuse' && cleaned.has(i))
    )
      started.delete(object);
  }
  return new Map(how === 'kill' ? [...started, ...open] : started);
}

/**
 * Checks that an injection reached the step it names, against the steps of
 * the control. The steps before it are the control's in the same order,
 * except the Git objects, which only have to be among the control's because
 * Git writes them at once. Each of these steps, the named one and every
 * object step of the whole run asks the storage for exactly what the
 * control's step of that name does. A refusal refused that step and no other,
 * and after a kill no step but a Git object that was already under way came
 * after it. A save that is refused can remove the temporary objects it has made.
 */
export function reachProblems(
  control: StorageStep[],
  run: StorageStep[],
  injection: Injection,
  gitDirectory: string,
  disk?: {
    before: ProjectSnapshot['entries'];
    reopened: Pick<ProjectSnapshot, 'entries' | 'git'>[];
  },
): string[] {
  const problems: string[] = [];
  const target = stepName(injection);
  const isTemporaryObject = (path: string) =>
    isGitObject(path, gitDirectory) &&
    path.slice(path.lastIndexOf('/') + 1).startsWith('.rc5-tmp-');
  const named = (steps: StorageStep[]) =>
    numberSteps(steps).map(({ step, name, occurrence }) => ({
      name: stepName({ step: name, occurrence }),
      step,
      isObject: isGitObject(step.path, gitDirectory),
    }));
  const namesOf = (entries: ReturnType<typeof named>) =>
    entries.map(({ name }) => name);
  const ran = named(run);
  const expected = named(control);
  const at = ran.findIndex(({ name }) => name === target);
  const atControl = expected.findIndex(({ name }) => name === target);
  if (atControl < 0) problems.push(`the control has no step ${target}`);
  if (at < 0) return [...problems, `the run never reached ${target}`];
  const before = namesOf(ran.slice(0, at).filter(({ isObject }) => !isObject));
  const expectedBefore = namesOf(
    expected.slice(0, atControl).filter(({ isObject }) => !isObject),
  );
  if (JSON.stringify(before) !== JSON.stringify(expectedBefore)) {
    problems.push(
      `the steps before ${target} are ${before.join(', ')} instead of ${expectedBefore.join(', ')}`,
    );
  }
  const asked = new Map(
    expected.map(({ name, step }) => [name, step.requests ?? []]),
  );
  // The temporary objects of the control that the run has made and has neither
  // moved nor removed yet.
  const temporary = new Set<string>();
  const cleaned = objectCleanup(run, gitDirectory);
  ran.forEach(({ name, step, isObject }, i) => {
    if (i > at && !isObject) return;
    const requests = asked.get(name);
    const cleansUp =
      injection.how === 'refuse' &&
      i > at &&
      step.action === 'delete' &&
      (temporary.has(step.path) ||
        (cleaned.has(i) && disk && !(step.path in disk.before)));
    if (cleansUp && cleaned.has(i) && disk) {
      const file = objectFile(step.path, gitDirectory);
      const published = run
        .slice(i + 1)
        .some(
          (later) =>
            later.path === step.path &&
            !later.refused &&
            later.action === 'commit',
        );
      for (const snapshot of disk.reopened) {
        if (
          step.path in snapshot.entries &&
          !(
            published &&
            file &&
            snapshot.git.objects[file.replace('/', '')] === null
          )
        )
          problems.push(`the cleaned object ${step.path} is still present`);
      }
    }
    if (!step.refused) {
      if (
        step.action === 'truncate' &&
        requests &&
        isTemporaryObject(step.path)
      )
        temporary.add(step.path);
      if (step.action === 'delete') temporary.delete(step.path);
      if (step.action === 'rename' && step.from) temporary.delete(step.from);
    }
    if (!requests) {
      // The other steps of an unknown name are already reported above.
      if (isObject && !cleansUp)
        problems.push(`the run took ${name}, which the control did not`);
    } else if (
      JSON.stringify(step.requests ?? []) !== JSON.stringify(requests)
    ) {
      problems.push(
        `${name} asked for ${step.requests?.join(', ') || 'nothing'} instead of ${requests.join(', ') || 'nothing'}`,
      );
    }
  });
  const refused = namesOf(ran.filter(({ step }) => step.refused));
  if (injection.how === 'refuse') {
    if (JSON.stringify(refused) !== JSON.stringify([target]))
      problems.push(`the run refused ${refused.join(', ') || 'nothing'}`);
  } else {
    if (refused.length) problems.push(`the run refused ${refused.join(', ')}`);
    const late = namesOf(ran.slice(at + 1).filter(({ isObject }) => !isObject));
    if (late.length)
      problems.push(`the run went on after the kill: ${late.join(', ')}`);
  }
  return problems;
}

/**
 * What a harness hands to the checks for one run of a scenario: the project
 * before the save, what the author was told, whether each cold reopen opened
 * the project, what each reopen read and the storage steps the save took.
 */
export interface ContractRun {
  before: ProjectSnapshot;
  /** What the author was told, or null when the run was killed first. */
  receipt: SaveReceipt | null;
  /** For each reopen, null when the project opened, or what the author saw instead. */
  openings: (string | null)[];
  reopened: ProjectSnapshot[];
  steps: StorageStep[];
}

export type Outcome =
  | 'opens'
  | 'whole'
  | 'one revision'
  | 'index'
  | 'untouched'
  | 'git'
  | 'stable'
  | 'receipt';

/** The outcomes in the order a harness checks them. */
export const outcomeNames: Outcome[] = [
  'opens',
  'whole',
  'one revision',
  'index',
  'untouched',
  'git',
  'stable',
  'receipt',
];

/**
 * The expected failures of one injection: for each outcome, the subjects it
 * fails on today, each with the loss it means.
 */
export type Marks = Partial<Record<Outcome, Record<string, string>>>;

/** The observable outcomes the contract checks for each injection. */
export const outcomes: Record<
  Outcome,
  {
    title: string;
    problems: (
      scenario: Scenario,
      run: ContractRun,
      revisions: Revisions,
      gitDirectory: string,
    ) => Problem[];
  }
> = {
  opens: {
    title: 'the project opens on both reopens',
    problems: (_scenario, run) =>
      run.openings.flatMap((opening, i) =>
        opening
          ? [{ subject: opening, text: `reopen ${i + 1}: ${opening}` }]
          : [],
      ),
  },
  whole: {
    title: 'each folder and file the save changes reopens whole',
    problems: (scenario, run, revisions, gitDirectory) =>
      wholeProblems(scenario, run.reopened, revisions, gitDirectory),
  },
  'one revision': {
    title: 'the changed files and the index reopen from one revision',
    problems: (scenario, run, revisions, gitDirectory) =>
      oneRevisionProblems(scenario, run, revisions, gitDirectory),
  },
  index: {
    title: 'the Git index reopens whole and matches one revision',
    problems: (_scenario, run, revisions) =>
      indexProblems(run.reopened, revisions),
  },
  untouched: {
    title: 'nothing else changes or appears',
    problems: (scenario, run, revisions, gitDirectory) =>
      untouchedProblems(scenario, run.reopened, revisions, gitDirectory),
  },
  git: {
    title: 'HEAD, the objects and the staged blobs reopen whole',
    problems: (_scenario, run, revisions, gitDirectory) =>
      gitProblems(run.reopened, revisions, gitDirectory),
  },
  stable: {
    title: 'the second reopen finds what the first found',
    problems: (_scenario, run) => stableReopenProblems(run.reopened),
  },
  receipt: {
    title: 'the author is not told saved unless the save reopens',
    problems: receiptProblems,
  },
};

/**
 * The problems of one outcome that are not on a marked subject. A mark expects
 * those that are, and every other one is wrong.
 */
export function unmarkedProblems(
  problems: Problem[],
  marks: Record<string, string> | undefined,
) {
  return problems.filter(({ subject }) => !marks?.[subject]);
}

/**
 * Every wrong outcome of one interrupted save, by name: each problem on a
 * subject that no mark names, and each marked loss that no longer happens.
 * `unmarked` gives the problems of an outcome that the marks have to cover, and
 * `all` those among which every marked loss has to be. A kill leaves the author
 * without a receipt to check.
 */
export function wrongOutcomes(
  marks: Marks,
  how: Injection['how'],
  unmarked: (outcome: Outcome) => Problem[],
  all: (outcome: Outcome) => Problem[],
): string[] {
  return outcomeNames.flatMap((outcome) => {
    if (outcome === 'receipt' && how === 'kill') return [];
    const { title } = outcomes[outcome];
    const marked = marks[outcome] ?? {};
    const found = unmarkedProblems(unmarked(outcome), marked).map(
      ({ subject, text }) => `${title}: not marked, ${subject} (${text})`,
    );
    const losses = Object.entries(marked);
    if (!losses.length) return found;
    const subjects = new Set(all(outcome).map(({ subject }) => subject));
    const gone = losses
      .filter(([subject]) => !subjects.has(subject))
      .map(
        ([subject, loss]) =>
          `${title}: marked but no longer happens, ${subject} (${loss})`,
      );
    return [...found, ...gone];
  });
}
