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
  | 'commit';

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

/** A project as compared by the contract. */
export interface ProjectSnapshot {
  /** Folders map to null and files to their bytes in base64. The Git index is left out here. */
  entries: Record<string, string | null>;
  /**
   * The Git index as path and object id. Its raw bytes are left out of the
   * comparison because they hold file times and inode numbers.
   */
  index: Record<string, string>;
  /** Why the index could not be read, or null when it is whole. */
  indexDamage: string | null;
}

export function snapshotProject(
  files: ProjectFiles,
  gitDirectory: string,
): ProjectSnapshot {
  const indexPath = `${gitDirectory}/index`;
  const entries: Record<string, string | null> = {};
  let index: ReturnType<typeof readGitIndex> = {
    entries: {},
    damage: 'the index is missing',
  };
  for (const path of Object.keys(files).sort()) {
    const bytes = files[path];
    if (path === indexPath && bytes) index = readGitIndex(bytes);
    else entries[path] = bytes ? toBase64(bytes) : null;
  }
  return { entries, index: index.entries, indexDamage: index.damage };
}

/**
 * Reads the path and object id of each entry of a version 2 or 3 Git index,
 * after checking the checksum at its end, so that a cut or damaged index is
 * reported instead of read in part.
 */
export function readGitIndex(bytes: Uint8Array): {
  entries: Record<string, string>;
  damage: string | null;
} {
  const damaged = (damage: string) => ({ entries: {}, damage });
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
    entries[new TextDecoder().decode(bytes.subarray(pathStart, pathEnd))] = oid;
    // Version 2 and 3 pad each entry with one to eight zeros to a multiple of eight.
    offset += Math.floor((pathEnd - offset + 8) / 8) * 8;
  }
  return { entries, damage: null };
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

function describeIndex(snapshot: ProjectSnapshot, path: string) {
  return snapshot.indexDamage ?? snapshot.index[path] ?? 'nothing';
}

/** The paths at which two snapshots differ, each with what both hold there. */
export function snapshotDifferences(
  actual: ProjectSnapshot,
  expected: ProjectSnapshot,
): string[] {
  const differences: string[] = [];
  const paths = new Set([
    ...Object.keys(actual.entries),
    ...Object.keys(expected.entries),
  ]);
  for (const path of [...paths].sort()) {
    if (actual.entries[path] !== expected.entries[path]) {
      differences.push(
        `${path} is ${describeEntry(actual.entries[path])} instead of ${describeEntry(expected.entries[path])}`,
      );
    }
  }
  if (actual.indexDamage !== expected.indexDamage) {
    differences.push(
      `the index reads as ${actual.indexDamage ?? 'whole'} instead of ${expected.indexDamage ?? 'whole'}`,
    );
  }
  const staged = new Set([
    ...Object.keys(actual.index),
    ...Object.keys(expected.index),
  ]);
  for (const path of [...staged].sort()) {
    if (actual.index[path] !== expected.index[path]) {
      differences.push(
        `the index holds ${describeIndex(actual, path)} for ${path} instead of ${describeIndex(expected, path)}`,
      );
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

function isGitObject(path: string, gitDirectory: string) {
  return path.startsWith(`${gitDirectory}/objects/`);
}

/**
 * Problems with a save that nothing interrupted, read from one cold reopen.
 * The written files hold exactly the scenario's bytes and the removed ones are
 * gone, every other working file and folder is as before, the index holds the
 * new blobs of exactly the touched files, Git objects are only added, and the
 * rest of the Git folder, HEAD included, is unchanged unless the scenario
 * commits.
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
    } else if (!scenario.commits || !path.startsWith(`${gitDirectory}/refs/`)) {
      expectEntry(path, before.entries[path]);
    }
  }
  for (const required of [fixturePaths.manifest, `${gitDirectory}/HEAD`]) {
    if (!after.entries[required]) problems.push(`${required} is missing`);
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
  for (const oid of Object.values(staged)) {
    const object = `${gitDirectory}/objects/${oid.slice(0, 2)}/${oid.slice(2)}`;
    if (!after.entries[object]) problems.push(`Git object ${oid} is missing`);
  }
  return problems;
}

/** The second cold reopen finds the same bytes as the first. */
export function stableReopenProblems(reopened: ProjectSnapshot[]): string[] {
  return reopened
    .slice(1)
    .flatMap((snapshot, i) =>
      snapshotDifferences(snapshot, reopened[0]).map(
        (difference) => `reopen ${i + 2} differs from reopen 1: ${difference}`,
      ),
    );
}

/**
 * Each file the scenario writes or removes reopens whole: exactly as it was
 * before the save or exactly as the completed save leaves it.
 */
export function touchedFileProblems(
  scenario: Scenario,
  reopened: ProjectSnapshot[],
  { before, after }: Revisions,
): string[] {
  return reopened.flatMap((snapshot, i) =>
    touchedPaths(scenario)
      .filter(
        (path) =>
          snapshot.entries[path] !== before.entries[path] &&
          snapshot.entries[path] !== after.entries[path],
      )
      .map(
        (path) =>
          `reopen ${i + 1} finds ${path} as ${describeEntry(snapshot.entries[path])}, which is neither ${describeEntry(before.entries[path])} from before the save nor ${describeEntry(after.entries[path])} from the save`,
      ),
  );
}

/**
 * The touched files that reopen whole, and the index where it reads and the
 * save changes it, all belong to one revision: none is from before the save while another is from
 * the save. Files that do not reopen whole are left to the check above.
 */
export function oneRevisionProblems(
  scenario: Scenario,
  reopened: ProjectSnapshot[],
  { before, after }: Revisions,
): string[] {
  return reopened.flatMap((snapshot, i) => {
    const sides: string[] = [];
    for (const path of touchedPaths(scenario)) {
      if (before.entries[path] === after.entries[path]) continue;
      if (snapshot.entries[path] === before.entries[path])
        sides.push(`${path} from before the save`);
      if (snapshot.entries[path] === after.entries[path])
        sides.push(`${path} from the save`);
    }
    if (!snapshot.indexDamage && indexText(before) !== indexText(after)) {
      const index = indexText(snapshot);
      if (index === indexText(before))
        sides.push('the index from before the save');
      else if (index === indexText(after))
        sides.push('the index from the save');
      else sides.push('an index from neither revision');
    }
    const fromBefore = sides.filter((side) => side.endsWith('before the save'));
    return fromBefore.length && fromBefore.length < sides.length
      ? [`reopen ${i + 1} mixes revisions: ${sides.join(', ')}`]
      : [];
  });
}

function indexText(snapshot: ProjectSnapshot) {
  return JSON.stringify(Object.entries(snapshot.index).sort());
}

/** The Git index reopens whole, with a matching checksum. */
export function indexProblems(reopened: ProjectSnapshot[]): string[] {
  return reopened.flatMap((snapshot, i) =>
    snapshot.indexDamage ? [`reopen ${i + 1}: ${snapshot.indexDamage}`] : [],
  );
}

/**
 * Everything the scenario does not touch reopens as it was: the other working
 * files and folders, the existing Git objects, and HEAD and the refs unless
 * the scenario commits.
 */
export function untouchedProblems(
  scenario: Scenario,
  reopened: ProjectSnapshot[],
  { before }: Revisions,
  gitDirectory: string,
): string[] {
  const touched = touchedPaths(scenario);
  return reopened.flatMap((snapshot, i) =>
    Object.keys(before.entries)
      .filter(
        (path) =>
          !touched.includes(path) &&
          !touched.some((file) => file.startsWith(path + '/')) &&
          path !== `${gitDirectory}/index` &&
          !(scenario.commits && path.startsWith(`${gitDirectory}/refs/`)) &&
          snapshot.entries[path] !== before.entries[path],
      )
      .map(
        (path) =>
          `reopen ${i + 1} finds ${path} as ${describeEntry(snapshot.entries[path])} instead of ${describeEntry(before.entries[path])}`,
      ),
  );
}

/** What the author was told when the save settled. */
export interface SaveReceipt {
  state: 'saved' | 'failed';
  message: string;
}

/** A save may only be reported as saved when every cold reopen holds the saved revision. */
export function receiptProblems(
  receipt: SaveReceipt,
  reopened: ProjectSnapshot[],
  { after }: Revisions,
): string[] {
  if (receipt.state !== 'saved') return [];
  return reopened.flatMap((snapshot, i) =>
    snapshotDifferences(snapshot, after).map(
      (difference) =>
        `the author was told "${receipt.message}", but reopen ${i + 1} finds ${difference}`,
    ),
  );
}

/**
 * One step a backend takes to store a save: a database transaction, a file
 * call or a handle call. `open` and `commit` are the start and end of a
 * writable stream, whose bytes replace the file only when it is committed.
 */
export interface StorageStep {
  action:
    | 'truncate'
    | 'write'
    | 'listing'
    | 'metadata'
    | 'delete'
    | 'open'
    | 'commit';
  path: string;
}

/**
 * Names a step by its action and path. Git writes the objects of several
 * files at once, in an order that differs from run to run, so a step inside
 * the objects folder is named by what it touches there, a folder or an
 * object, and not by which one.
 */
export function describeStep(
  { action, path }: StorageStep,
  gitDirectory: string,
) {
  if (!isGitObject(path, gitDirectory)) return `${action} ${path}`;
  const inside = path.slice(`${gitDirectory}/objects/`.length);
  return `${action} ${gitDirectory}/objects/${inside.includes('/') ? '<object>' : '<folder>'}`;
}

/**
 * Where a harness interrupts a save. `refuse` has the backend's own storage
 * layer refuse the numbered step, counted from one, so that none of it is
 * kept. `kill` ends the page or process right after the numbered step, with no
 * unload and no further storage call.
 */
export interface Injection {
  how: 'refuse' | 'kill';
  step: number;
}

export function describeInjection(
  { how, step }: Injection,
  steps: StorageStep[],
  gitDirectory: string,
) {
  const named = steps[step - 1]
    ? describeStep(steps[step - 1], gitDirectory)
    : 'nothing';
  return how === 'refuse'
    ? `refusing step ${step}, ${named}`
    : `killing after step ${step}, ${named}`;
}

/**
 * The injections a backend has to run for a scenario, from the steps of a
 * save that nothing interrupted. Consecutive steps on one path form one file
 * step, and all Git objects form one. Each file step is refused at its first
 * step, and again at its first write after the file was cut short, because
 * that write is where a file can be left empty. The Git objects are refused
 * only at their first step: their order inside the group differs from run to
 * run, so a later step has no fixed place, and an object left empty is the
 * case bug-near-full-git.spec.ts covers. A hard kill follows the last step of
 * each file step, where one part of the save is complete and the next has
 * not begun.
 */
export function requiredInjections(
  steps: StorageStep[],
  gitDirectory: string,
): Injection[] {
  const groupOf = (path: string) =>
    isGitObject(path, gitDirectory) ? 'objects' : path;
  const refusals = new Set<number>();
  const kills: number[] = [];
  const cut = new Set<string>();
  const written = new Set<string>();
  steps.forEach(({ action, path }, i) => {
    const step = i + 1;
    const group = groupOf(path);
    if (i === 0 || groupOf(steps[i - 1].path) !== group) refusals.add(step);
    if (i === steps.length - 1 || groupOf(steps[i + 1].path) !== group)
      kills.push(step);
    if (action === 'truncate') cut.add(path);
    if (
      action === 'write' &&
      group !== 'objects' &&
      cut.has(path) &&
      !written.has(group)
    ) {
      refusals.add(step);
      written.add(group);
    }
  });
  return [
    ...[...refusals]
      .sort((a, b) => a - b)
      .map((step) => ({
        how: 'refuse' as const,
        step,
      })),
    ...kills.map((step) => ({
      how: 'kill' as const,
      step,
    })),
  ];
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
  | 'touched files'
  | 'one revision'
  | 'index'
  | 'untouched'
  | 'stable'
  | 'receipt';

/**
 * An injection of a backend's matrix, the step of the control run it has to
 * hit, and its expected failures, each with the loss it means.
 */
export interface MatrixPoint extends Injection {
  hits: string;
  marks?: Partial<Record<Outcome, string>>;
}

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
    ) => string[];
  }
> = {
  opens: {
    title: 'the project opens on both reopens',
    problems: (_scenario, run) =>
      run.openings.flatMap((opening, i) =>
        opening ? [`reopen ${i + 1}: ${opening}`] : [],
      ),
  },
  'touched files': {
    title: 'each file the save touches reopens whole',
    problems: (scenario, run, revisions) =>
      touchedFileProblems(scenario, run.reopened, revisions),
  },
  'one revision': {
    title: 'the touched files and the index reopen from one revision',
    problems: (scenario, run, revisions) =>
      oneRevisionProblems(scenario, run.reopened, revisions),
  },
  index: {
    title: 'the Git index reopens whole',
    problems: (_scenario, run) => indexProblems(run.reopened),
  },
  untouched: {
    title: 'everything the save does not touch reopens unchanged',
    problems: (scenario, run, revisions, gitDirectory) =>
      untouchedProblems(scenario, run.reopened, revisions, gitDirectory),
  },
  stable: {
    title: 'the second reopen finds what the first found',
    problems: (_scenario, run) => stableReopenProblems(run.reopened),
  },
  receipt: {
    title: 'the author is not told saved unless the save reopens',
    problems: (_scenario, run, revisions) =>
      run.receipt ? receiptProblems(run.receipt, run.reopened, revisions) : [],
  },
};

export function pointName({ how, step, hits }: MatrixPoint) {
  return `${how === 'refuse' ? 'refusing' : 'killing after'} step ${step}, ${hits}`;
}
