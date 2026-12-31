import { lstatIfThere, type PullProject } from './pullRules';

// Other programs can stage files in a project on the disk too, and Git does not
// tell who staged a file. So the app notes in the Git data what it has staged
// itself for commits limited to those files. A note that is missing, damaged or of
// another branch names no file, so it can make a commit smaller but not larger.

/** A file in a commit or in the index. */
export interface Entry {
  id: string;
  mode: number;
}

/** A file as the app staged it. An entry is null where the file does not exist. */
export interface NotedFile {
  /** What was staged. */
  index: Entry | null;
  /** What the last commit held at that time. */
  head: Entry | null;
}

export type NotedFiles = Map<string, NotedFile>;

type NoteProject = Pick<PullProject, 'gitdir'> & {
  fs: PullProject['fs'] & {
    promises: {
      readFile: (
        path: string,
        options: { encoding: 'utf8' },
      ) => Promise<unknown>;
      writeFile: (path: string, data: string) => Promise<unknown>;
    };
  };
};

const noteOf = ({ gitdir }: NoteProject) => `${gitdir}/rapid-staged.json`;

/** An entry in the note, as its content ID and its permissions. */
type Pair = [id: string, mode: number] | null;
type Row = [file: string, index: Pair, head: Pair];

const isPair = (value: unknown): value is Pair =>
  value === null ||
  (Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    /^[0-9a-f]{40}$/.test(value[0]) &&
    typeof value[1] === 'number');

const isRow = (row: unknown): row is Row =>
  Array.isArray(row) &&
  row.length === 3 &&
  typeof row[0] === 'string' &&
  isPair(row[1]) &&
  isPair(row[2]);

const toEntry = (pair: Pair): Entry | null =>
  pair && { id: pair[0], mode: pair[1] };

const toPair = (entry: Entry | null): Pair => entry && [entry.id, entry.mode];

const isNote = (
  value: unknown,
): value is {
  version: 1;
  branch: unknown;
  files: Row[];
} =>
  typeof value === 'object' &&
  value !== null &&
  'version' in value &&
  value.version === 1 &&
  'branch' in value &&
  'files' in value &&
  Array.isArray(value.files) &&
  value.files.every(isRow);

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Reads the note as it is now, and gives a way to put it back. */
export async function rememberStagedNote(project: NoteProject) {
  const { promises } = project.fs;
  const file = noteOf(project);
  const read = async () =>
    (await lstatIfThere(project.fs, file))
      ? String(await promises.readFile(file, { encoding: 'utf8' }))
      : null;
  const before = await read();
  return async () => {
    if ((await read()) === before) return;
    if (before !== null) await promises.writeFile(file, before);
    else await promises.unlink(file);
  };
}

/**
 * Reads what the app has staged on a branch.
 * @throws When the note is there and the disk does not give it.
 */
export async function readStagedNote(
  project: NoteProject,
  branch: string | null,
): Promise<NotedFiles> {
  const file = noteOf(project);
  if (!(await lstatIfThere(project.fs, file))) return new Map();
  const note = parse(
    String(await project.fs.promises.readFile(file, { encoding: 'utf8' })),
  );
  if (!isNote(note) || note.branch !== branch) return new Map();
  return new Map(
    note.files.map(([name, index, head]) => [
      name,
      { index: toEntry(index), head: toEntry(head) },
    ]),
  );
}

export async function writeStagedNote(
  project: NoteProject,
  branch: string | null,
  noted: NotedFiles,
) {
  const note = noteOf(project);
  // A missing note says the same as one that names no file.
  if (!noted.size && !(await lstatIfThere(project.fs, note))) return;
  const files = [...noted].map(
    ([file, { index, head }]): Row => [file, toPair(index), toPair(head)],
  );
  await project.fs.promises.writeFile(
    note,
    JSON.stringify({ version: 1, branch, files }),
  );
}
