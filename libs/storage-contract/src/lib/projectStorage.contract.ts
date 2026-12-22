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

/** Paths of the fixture course, relative to the project root. */
export const fixturePaths = {
  manifest: `${course}/RC5.yaml`,
  firstSlide: `${lesson}/opening.md`,
  secondSlide: `${lesson}/closing.md`,
};

const manifest = `blocks:
  - blockName: ${course}
    aus:
      - auName: intro
        dirPath: ${lesson}
        slides:
          - slideTitle: Opening
            filepath: ${fixturePaths.firstSlide}
          - slideTitle: Closing
            filepath: ${fixturePaths.secondSlide}
    blockDescription: ""
courseTheme:
  blockPadding: none
  contentWidth: none
  defaultAlignment: left
  defaultActivityAlignment: center
gitBranch: ${fixtureBranch}
buildTime: ${saveTime}
courseId: https://example.com/${course}
courseTitle: ${course}
courseDescription: The course every storage backend is checked with
rc5Version: 0.28.0
`;

/** The working files of the fixture course, which the harness commits once before the first scenario. */
export const fixtureFiles: Record<string, Uint8Array> = {
  [fixturePaths.manifest]: encoder.encode(manifest),
  [fixturePaths.firstSlide]: encoder.encode(
    '# Opening\n\nThe text that was saved before the scenario began.\n',
  ),
  [fixturePaths.secondSlide]: encoder.encode(
    '# Closing\n\nA neighbour that no scenario touches.\n',
  ),
};

export type ScenarioId = 'slide-edit';

export interface Scenario {
  id: ScenarioId;
  /** What the author does, in their words. */
  title: string;
  /** Files whose bytes the completed save has to hold exactly. */
  written: Record<string, Uint8Array>;
  /** Files the scenario may change beyond those it writes, such as the manifest that records the build time. */
  mayChange: string[];
}

export const scenarios: Record<ScenarioId, Scenario> = {
  'slide-edit': {
    id: 'slide-edit',
    title: 'saving an edit of one slide',
    written: {
      [fixturePaths.firstSlide]: encoder.encode('# Contract edit\n'),
    },
    mayChange: [fixturePaths.manifest],
  },
};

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
}

export function snapshotProject(
  files: ProjectFiles,
  gitDirectory: string,
): ProjectSnapshot {
  const indexPath = `${gitDirectory}/index`;
  const entries: Record<string, string | null> = {};
  let index: Record<string, string> = {};
  for (const path of Object.keys(files).sort()) {
    const bytes = files[path];
    if (path === indexPath && bytes) index = parseGitIndex(bytes);
    else entries[path] = bytes ? toBase64(bytes) : null;
  }
  return { entries, index };
}

/** Reads the path and object id of each entry of a version 2 or 3 Git index. */
export function parseGitIndex(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = String.fromCharCode(...bytes.subarray(0, 4));
  const version = bytes.length >= 12 ? view.getUint32(4) : 0;
  if (signature !== 'DIRC' || (version !== 2 && version !== 3)) {
    return { '(unreadable index)': `${bytes.length} bytes` };
  }
  const entries: Record<string, string> = {};
  let offset = 12;
  for (let count = view.getUint32(8); count > 0; count--) {
    if (offset + 62 > bytes.length) {
      entries['(truncated index)'] = `${bytes.length} bytes`;
      break;
    }
    const oid = [...bytes.subarray(offset + 40, offset + 60)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    const flags = view.getUint16(offset + 60);
    const pathStart = offset + 62 + (flags & 0x4000 ? 2 : 0);
    const pathEnd = bytes.indexOf(0, pathStart);
    if (pathEnd < 0) {
      entries['(truncated index)'] = `${bytes.length} bytes`;
      break;
    }
    entries[new TextDecoder().decode(bytes.subarray(pathStart, pathEnd))] = oid;
    // Version 2 and 3 pad each entry with one to eight zeros to a multiple of eight.
    offset += Math.floor((pathEnd - offset + 8) / 8) * 8;
  }
  return entries;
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
  const staged = new Set([
    ...Object.keys(actual.index),
    ...Object.keys(expected.index),
  ]);
  for (const path of [...staged].sort()) {
    if (actual.index[path] !== expected.index[path]) {
      differences.push(
        `the index holds ${actual.index[path] ?? 'nothing'} for ${path} instead of ${expected.index[path] ?? 'nothing'}`,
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

/**
 * Problems with a completed save: the written files must hold exactly the
 * scenario's bytes, and nothing beyond the scenario's own files may change in
 * the working tree.
 */
export function completedSaveProblems(
  scenario: Scenario,
  { before, after }: Revisions,
  gitDirectory: string,
): string[] {
  const problems: string[] = [];
  for (const [path, bytes] of Object.entries(scenario.written)) {
    if (after.entries[path] !== toBase64(bytes)) {
      problems.push(
        `${path} is ${describeEntry(after.entries[path])} instead of ${describeEntry(toBase64(bytes))}`,
      );
    }
  }
  const allowed = new Set([
    ...Object.keys(scenario.written),
    ...scenario.mayChange,
  ]);
  const paths = new Set([
    ...Object.keys(before.entries),
    ...Object.keys(after.entries),
  ]);
  for (const path of paths) {
    if (
      !allowed.has(path) &&
      !path.startsWith(gitDirectory + '/') &&
      before.entries[path] !== after.entries[path]
    ) {
      problems.push(`${path} changed although the scenario does not touch it`);
    }
  }
  return problems;
}

/**
 * Problems with the project as reopened after an interrupted save: each cold
 * reopen must find exactly the revision from before the save or exactly the
 * revision a completed save writes, the Git index included.
 */
export function wholeRevisionProblems(
  reopened: ProjectSnapshot[],
  { before, after }: Revisions,
): string[] {
  return reopened.flatMap((snapshot, i) => {
    const fromBefore = snapshotDifferences(snapshot, before);
    const fromAfter = snapshotDifferences(snapshot, after);
    if (!fromBefore.length || !fromAfter.length) return [];
    const closer =
      fromAfter.length < fromBefore.length
        ? { name: 'the saved revision', differences: fromAfter }
        : { name: 'the revision before the save', differences: fromBefore };
    return closer.differences.map(
      (difference) =>
        `reopen ${i + 1}, compared with ${closer.name}: ${difference}`,
    );
  });
}

/** What the author was told when the save settled. */
export interface SaveReceipt {
  state: 'saved' | 'failed';
  message: string;
}

/** A save may only be reported as saved when the reopened project holds the saved revision. */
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

/** One step a backend takes to store a save: a database transaction, a file call or a handle call. */
export interface StorageStep {
  action: 'truncate' | 'write' | 'listing' | 'metadata' | 'delete';
  path: string;
}

export function describeStep({ action, path }: StorageStep) {
  return `${action} ${path}`;
}

/** Where a harness interrupts a save: the step it refuses, counted from one. */
export interface Injection {
  refuse: number;
}
