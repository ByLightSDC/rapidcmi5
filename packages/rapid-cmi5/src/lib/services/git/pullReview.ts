import {
  type CommitOutcome,
  commitFiles,
  type CommitProject,
  idOf,
  stageLastCommit,
} from './commitRules';
import { hasErrorCode } from './gitErrors';
import {
  addEmptyValues,
  type Entry,
  manifest,
  outline,
  paths,
  same,
  sameBytes,
} from './courseComparison';
import { isBytes, isSame, stageTogether } from './gitIndex';
import { pairByTitle } from './lessonGroups';
import {
  type Commits,
  type Decision,
  readSources,
  type RemovedSlide,
  review,
  type ReviewItem,
  type Sources,
} from './mergeReview';
import {
  hasOpenReview,
  type PullNote,
  readNote,
  removeNote,
  writeNote,
} from './pullNote';
import {
  applyIncoming,
  type BothSides,
  emptiedFolders,
  findFilesInTheWay,
  findUnmerged,
  foldersOf,
  type Incoming,
  lstatIfThere,
  pendingChanges,
  type PullOutcome,
  type PullPlan,
  readOpenMerge,
  type StatusRow,
  tipOf,
} from './pullRules';

export { isAnswers, isCommits } from './pullNote';
export { hasOpenReview };
export type { Choice, Decision, RemovedSlide } from './mergeReview';

// What happens when a pull brings in files that the author has changed too. The
// pull leaves only a note. Applying the decisions writes the checked result and
// commits it. The browser and the main process of the desktop app both run this
// file, so it imports no Git and no file system.

type WriteFs = CommitProject['fs'] & {
  promises: {
    mkdir: (path: string) => Promise<unknown>;
    rmdir: (path: string) => Promise<unknown>;
    writeFile: (
      path: string,
      data: string | Uint8Array,
      options?: { mode?: number },
    ) => Promise<unknown>;
  };
};

/** A project with what a host does before many of its files are written. */
export interface ReviewProject extends CommitProject {
  git: CommitProject['git'] &
    Pick<typeof import('isomorphic-git'), 'getConfig'>;
  fs: WriteFs;
  /** Compares every file of the last commit, the disk and the index. */
  readStatus: () => Promise<StatusRow[]>;
  canChange?: (plan: PullPlan) => Promise<boolean>;
}

type Reviewed = ReturnType<typeof review>;

/** A question with the lessons and slides of each side that the other side lacks. */
export type Question = ReviewItem & {
  removed: Record<'mine' | 'theirs', RemovedSlide[]>;
  /** The edited slides of each side that an answer about more than one replaces. */
  replaced: Record<'mine' | 'theirs', RemovedSlide[]>;
};

/** What the author has decided, and about which commits. */
export interface ApplyRequest {
  commits: Commits;
  decisions: readonly Decision[];
  author?: { name: string; email: string };
}

export type ReviewState =
  | { status: 'none' }
  /** The branch or its last commit is another one now. */
  | { status: 'outdated'; isHalfway: boolean; commits: Commits }
  | { status: 'unreadable'; reason: 'note' }
  /** The way back comes first when some of the files are written. */
  | { status: 'unreadable'; reason: 'commits'; isHalfway: boolean }
  | {
      /** Halfway means that some of the files are written, and no commit is made. */
      status: 'open' | 'halfway';
      commits: Commits;
      items: Question[];
      combined: Reviewed['combined'];
      /** Why the result cannot be applied, in the words of the author. */
      refusals: string[];
      isReady: boolean;
      /** The commit is made, so there is no way back. Applying again ends the pull. */
      isCommitted: boolean;
    };

/** Whether the pull can end now. Once files are written, the way back comes first. */
export const canEndReview = (review: ReviewState) =>
  review.status === 'open' ||
  (review.status === 'unreadable' &&
    (review.reason === 'note' || !review.isHalfway));

export type ApplyOutcome =
  /** An index that somebody else changed is left alone, and may be behind here. */
  | { status: 'applied'; notStaged?: string[] }
  | {
      status: 'refused';
      reason:
        | 'undecided'
        | 'outdated'
        | 'openMerge'
        | 'cannotMerge'
        /** The commits are not there, or do not lead to what was written. */
        | 'unreadable';
    }
  | { status: 'refused'; reason: 'check'; messages: string[] }
  /** Nothing is written yet. */
  | {
      status: 'refused';
      reason: 'changedFiles' | 'filesInTheWay';
      files: string[];
    }
  /** These files were changed by another program after the first one was written. */
  | { status: 'halfway'; files: string[] }
  /** Some files are written, and the host cannot change the rest now. */
  | { status: 'halfway'; reason: 'cannotMerge' }
  /** The files are written, and the commit was refused or its index is behind. */
  | { status: 'halfway'; commit: CommitOutcome };

const isMissingInGit = (error: unknown) => hasErrorCode(error, 'NotFoundError');

/** The versions of the last review, which cannot change because commits cannot. */
let latest: { key: string; sources: Sources } | undefined;

type Losses = Pick<Question, 'removed' | 'replaced'>;
const bothSides = [
  ['mine', 'theirs'],
  ['theirs', 'mine'],
] as const;

/**
 * Names the slides that an answer about a course that cannot be read takes out. A side
 * that can be read has titles for them. Of the other one, only the files are known.
 */
function nameInUnread(
  { files }: Sources,
  { covers, slides = [] }: ReviewItem,
  isUnread: Record<'mine' | 'theirs', boolean>,
): Losses {
  const of = (side: 'mine' | 'theirs', other: 'mine' | 'theirs') =>
    slides.filter(({ kind, path }) => {
      const bytes = files[side].get(path);
      const twin = files[other].get(path);
      // The course file is the path of a lesson. Any other file that is equal stays.
      if (kind !== 'lesson' && bytes && sameBytes(bytes, twin)) return false;
      if (kind !== 'file') return !isUnread[side];
      return (
        isUnread[side] && covers?.[side].includes(path) && (bytes || !twin)
      );
    });
  return {
    removed: { mine: of('mine', 'theirs'), theirs: of('theirs', 'mine') },
    replaced: { mine: [], theirs: [] },
  };
}

/** Answers every question with one side, also those that follow from an answer. */
function answerAll(sources: Sources, choice: 'mine' | 'theirs') {
  const answers = new Map<string, Decision>();
  let result = review(sources, []);
  while (result.items.some(({ id }) => !answers.has(id))) {
    for (const { id } of result.items) answers.set(id, { id, choice });
    result = review(sources, [...answers.values()]);
  }
  return result;
}

/** The files that the project holds in the end when one side is taken everywhere. */
function endWith(sources: Sources, choice: 'mine' | 'theirs') {
  const { target } = answerAll(sources, choice);
  // The check can refuse this result. Then only the version itself is known.
  if (!target) return sources.files[choice];
  const left = new Map(sources.files.mine);
  for (const [file, bytes] of target)
    if (bytes) left.set(file, bytes);
    else left.delete(file);
  return left;
}

/** The files that the answer to a question decides about. */
const pathsOf = ({ covers, mine, theirs }: ReviewItem) => [
  ...Object.values(covers ?? {}).flat(),
  ...[mine, theirs].flatMap((side) => side?.path ?? []),
];

/** Adds the other files that an answer takes out, such as a picture of a lesson. */
function addFiles(
  { files }: Sources,
  ends: Pick<Sources['files'], 'mine' | 'theirs'>,
  item: ReviewItem,
  { removed, replaced }: Losses,
  slides: Set<string>,
  elsewhere: Set<string>,
) {
  for (const [side, other] of bothSides)
    for (const path of new Set(item.covers?.[side])) {
      const bytes = files[side].get(path);
      const old = files.base.get(path);
      const isNamed = [...removed[side], ...replaced[side]].some(
        (one) => one.path === path,
      );
      if (!bytes || isNamed || slides.has(path)) continue;
      if (path === item[side]?.path) continue;
      const isEdited = !sameBytes(bytes, old);
      const isReplaced = ends[other].has(path);
      // What goes with both answers, or was only updated, is no choice.
      if (!isEdited && (isReplaced || !ends[side].has(path))) continue;
      // The same content under another name is not lost, unless the answer to
      // another question can take that file out.
      const hasCopy = [...ends[other]].some(
        ([name, one]) => !elsewhere.has(name) && sameBytes(one, bytes),
      );
      if (hasCopy) continue;
      (isReplaced ? replaced : removed)[side].push({
        ...{ kind: 'file', path, title: path },
        change: !old ? 'added' : isEdited ? 'edited' : undefined,
      });
    }
}

/** Whether two entries of a course differ in more than their place. */
const isOtherEntry = (one: Entry, other: Entry) =>
  !sameBytes(one.bytes, other.bytes) ||
  !same(
    { ...one.fields, filepath: '', dirPath: '' },
    { ...other.fields, filepath: '', dirPath: '' },
  );

/**
 * Adds to each question what an answer takes out of the project or replaces. Slides
 * that only moved are paired as in the merge, so they do not count as removed.
 */
function nameRemoved(sources: Sources, items: ReviewItem[]): Question[] {
  const { files } = sources;
  const unread = new Map<string, Record<'mine' | 'theirs', boolean>>();
  const listed = new Set<string>();
  const removed: Question['removed'] = { mine: [], theirs: [] };
  const replaced: Question['replaced'] = { mine: [], theirs: [] };
  for (const course of paths(files.mine, files.theirs).filter(manifest)) {
    const base = outline(files.base, course) ?? new Map();
    const mine = outline(files.mine, course, base);
    const theirs = outline(files.theirs, course, base);
    if (!mine || !theirs) {
      unread.set(course, { mine: !mine, theirs: !theirs });
      continue;
    }
    for (const side of [mine, theirs]) pairByTitle(base, side);
    addEmptyValues(base, mine, theirs);
    for (const [side, own, other] of [
      ['mine', mine, theirs],
      ['theirs', theirs, mine],
    ] as const)
      for (const [key, entry] of own) {
        const { where, fields, children, parent } = entry;
        const old = base.get(key);
        const twin = other.get(key);
        // Two new slides with one file name in different lessons are two slides.
        const isKept = twin && (old || children || twin.parent === parent);
        if (!['lesson', 'slide'].includes(where.kind)) continue;
        if (!children) listed.add(where.path);
        const path = children ? String(fields.dirPath) : where.path;
        const isEdited = old && isOtherEntry(old, entry);
        const change = !old ? 'added' : isEdited ? 'edited' : undefined;
        if (!isKept) removed[side].push({ ...where, path, change });
        else if (change && isOtherEntry(twin, entry))
          replaced[side].push({ ...where, path, change });
      }
  }
  const ends = items.some(({ covers }) => covers) && {
    mine: endWith(sources, 'mine'),
    theirs: endWith(sources, 'theirs'),
  };
  return items.map((item) => {
    const { covers } = item;
    const isUnread = unread.get((item.mine ?? item.theirs)?.path ?? '');
    const isAbout = (side: 'mine' | 'theirs') => (slide: RemovedSlide) =>
      (covers?.[side] ?? [item[side]?.path]).includes(slide.path);
    const of = (slides: Question['removed']) => ({
      mine: slides.mine.filter(isAbout('mine')),
      theirs: slides.theirs.filter(isAbout('theirs')),
    });
    // The title of any other question already names the slide.
    const none = { mine: [], theirs: [] };
    const losses =
      covers && isUnread
        ? nameInUnread(sources, item, isUnread)
        : { removed: of(removed), replaced: covers ? of(replaced) : none };
    const others = items.filter(({ id }) => id !== item.id);
    const elsewhere = new Set(others.flatMap(pathsOf));
    if (ends) addFiles(sources, ends, item, losses, listed, elsewhere);
    return { ...item, ...losses };
  });
}

/** Reads the versions, or gives null when the commits are not there or do not fit. */
async function sourcesOf(
  project: ReviewProject,
  commits: Commits,
): Promise<Sources | null> {
  const { git, fs, dir, gitdir } = project;
  const { base, mine, theirs } = commits;
  const key = [gitdir, base, mine, theirs].join('\n');
  try {
    // What was read before does not tell whether the commits are still there.
    for (const oid of [base, mine, theirs])
      await git.readCommit({ fs, dir, gitdir, oid });
    if (latest?.key !== key) {
      const oids = [mine, theirs];
      const bases = await git.findMergeBase({ fs, dir, gitdir, oids });
      if (bases.join() !== base) return null;
      latest = { key, sources: await readSources(project, commits) };
    }
    return latest.sources;
  } catch (error) {
    if (isMissingInGit(error)) return null;
    throw error;
  }
}

/** The bytes of a file on the disk, or null when no file has exactly this name. */
async function readExact({ fs, dir }: ReviewProject, file: string) {
  const at = file.lastIndexOf('/');
  const folder = at < 0 ? dir : `${dir}/${file.slice(0, at)}`;
  for (const each of foldersOf(file)) {
    const stats = await lstatIfThere(fs, `${dir}/${each}`);
    if (!stats) return null;
    // A link could lead out of the project.
    if (!stats.isDirectory())
      throw new Error(`Something else is at the place of the folder ${each}.`);
  }
  // A disk that ignores case would answer for a file with another name.
  const names = (await fs.promises.readdir(folder)).map(String);
  if (!names.includes(file.slice(at + 1))) return null;
  if (!(await lstatIfThere(fs, `${dir}/${file}`))?.isFile())
    throw new Error(`Something else is at the place of the file ${file}.`);
  const bytes = await fs.promises.readFile(`${dir}/${file}`);
  if (!isBytes(bytes)) throw new TypeError(`Could not read ${file}.`);
  return bytes;
}

const isEqual = (one: Uint8Array | null, other: Uint8Array | null) =>
  one && other ? isSame(one, other) : one === other;

/** The files of a commit, and whether a system can run them as programs. */
async function filesIn(
  { git, fs, dir, gitdir }: ReviewProject,
  commit: string,
): Promise<Map<string, { id: string; isProgram: boolean }>> {
  const found: [string, { id: string; isProgram: boolean }][] = await git.walk({
    fs,
    dir,
    gitdir,
    trees: [git.TREE({ ref: commit })],
    map: async (file, [entry]) =>
      entry && (await entry.type()) === 'blob'
        ? [
            file,
            {
              id: await entry.oid(),
              isProgram: (await entry.mode()) === 0o100755,
            },
          ]
        : undefined,
    // Without this, the pairs would be joined into one list.
    reduce: async (parent, children) => [
      ...(parent ? [parent] : []),
      ...children.flat(),
    ],
  });
  return new Map(found);
}

async function writeOne(
  { fs, dir }: ReviewProject,
  file: string,
  bytes: Uint8Array,
  isProgram = false,
) {
  for (const folder of foldersOf(file))
    if (!(await lstatIfThere(fs, `${dir}/${folder}`)))
      await fs.promises.mkdir(`${dir}/${folder}`);
  await fs.promises.writeFile(
    `${dir}/${file}`,
    bytes,
    isProgram ? { mode: 0o777 } : undefined,
  );
}

/** Removes the folders that lost their last file, as Git does. */
async function removeEmptied({ fs, dir }: ReviewProject, removed: string[]) {
  const folders = [...new Set(removed.flatMap(foldersOf))].sort().reverse();
  for (const folder of folders) {
    const full = `${dir}/${folder}`;
    if (!(await lstatIfThere(fs, full))) continue;
    if (!(await fs.promises.readdir(full)).length)
      await fs.promises.rmdir(full);
  }
}

/** Says what the author has to decide, and what follows from the answers so far. */
export async function readPullReview(
  project: ReviewProject,
  decisions: readonly Decision[],
): Promise<ReviewState> {
  const found = await readNote(project);
  if (found.status === 'none') return found;
  if (found.status === 'unreadable') return { ...found, reason: 'note' };
  const { commits, applying } = found.note;
  const isHalfway = applying !== undefined;
  if (found.status === 'outdated')
    return { status: 'outdated', isHalfway, commits };
  // Nothing is left to decide, and the end needs the own commits only.
  if (found.status === 'committed')
    return {
      status: 'halfway',
      commits,
      items: [],
      combined: [],
      refusals: [],
      isReady: true,
      isCommitted: true,
    };
  const sources = await sourcesOf(project, commits);
  if (!sources) return { status: 'unreadable', reason: 'commits', isHalfway };
  const { items, combined, target, refusals } = review(
    sources,
    applying?.decisions ?? decisions,
  );
  for (const { cause } of refusals)
    if (cause) console.warn('Could not combine both versions', cause);
  return {
    status: applying ? 'halfway' : 'open',
    commits,
    items: nameRemoved(sources, items),
    combined,
    refusals: refusals.map(({ message }) => message),
    isReady: target !== null,
    isCommitted: false,
  };
}

/** What the answers lead to, and the content ID of each file that changes. */
async function planOf(
  project: ReviewProject,
  sources: Sources,
  decisions: readonly Decision[],
) {
  const { target, refusals } = review(sources, decisions);
  const changed = new Map(
    [...(target ?? [])].filter(
      ([file, bytes]) => !isEqual(sources.files.mine.get(file) ?? null, bytes),
    ),
  );
  const ids = new Map<string, string | null>();
  for (const [file, bytes] of changed)
    ids.set(file, await idOf(project, bytes));
  return { target, refusals, changed, ids };
}

/**
 * Writes the result of the decisions and commits it. Nothing is written before
 * all of it was checked, and the note says that it is being applied before the
 * first file changes. A second call goes on with the same decisions.
 */
export async function applyReview(
  project: ReviewProject,
  { commits: reviewed, decisions, author }: ApplyRequest,
): Promise<ApplyOutcome> {
  const { fs, dir } = project;
  const found = await readNote(project);
  const isReviewed =
    (found.status === 'open' || found.status === 'committed') &&
    (['base', 'mine', 'theirs'] as const).every(
      (side) => found.note.commits[side] === reviewed[side],
    );
  if (!isReviewed) return { status: 'refused', reason: 'outdated' };
  if (found.status === 'committed') {
    const notStaged = await stageLastCommit(project, reviewed.mine, found.made);
    // A commit of an index that is behind would take the merge back, so the
    // note keeps the project from it until the author has staged the files.
    if (notStaged.length) return { status: 'applied', notStaged };
    await removeNote(project);
    return { status: 'applied' };
  }
  if ((await readOpenMerge(project)).length)
    return { status: 'refused', reason: 'openMerge' };
  const { note } = found;
  const { branch, commits, applying, description } = note;
  const answers = applying?.decisions ?? decisions;
  const sources = await sourcesOf(project, commits);
  if (!sources) return { status: 'refused', reason: 'unreadable' };
  const { target, refusals, changed, ids } = await planOf(
    project,
    sources,
    answers,
  );
  if (refusals.length)
    return {
      status: 'refused',
      reason: 'check',
      messages: refusals.map(({ message }) => message),
    };
  if (!target) return { status: 'refused', reason: 'undecided' };

  const own = (file: string) => sources.files.mine.get(file) ?? null;
  const before = applying && Object.entries(applying.files);
  if (
    before &&
    (before.length !== ids.size ||
      before.some(([file, id]) => ids.get(file) !== id))
  )
    return { status: 'refused', reason: 'unreadable' };
  /** Whether a file is as the pull left it, or as an earlier try to apply did. */
  const isExpected = (file: string, bytes: Uint8Array | null) =>
    isEqual(bytes, own(file)) ||
    (applying !== undefined &&
      (isEqual(bytes, changed.get(file) ?? null) ||
        // A browser that was closed leaves a new file without its text.
        (!own(file) && bytes?.length === 0)));
  const unexpected: string[] = [];
  for (const file of changed.keys())
    if (!isExpected(file, await readExact(project, file)))
      unexpected.push(file);
  const pending = pendingChanges(
    (await project.readStatus()).filter(
      ([file, head, , index]) =>
        !applying || !changed.has(file) || head !== index,
    ),
  );
  const added = [...changed.keys()].filter((file) => !own(file));
  const removed = [...changed.keys()].filter((file) => !changed.get(file));
  const edited = [
    ...new Set([...unexpected.filter(own), ...(pending?.files ?? [])]),
  ];
  if (edited.length)
    return applying
      ? { status: 'halfway', files: edited }
      : { status: 'refused', reason: 'changedFiles', files: edited };
  const inTheWay = (
    await findFilesInTheWay(project, new Set(sources.files.mine.keys()), added)
  ).filter((file) => !added.includes(file) || unexpected.includes(file));
  if (inTheWay.length)
    return applying
      ? { status: 'halfway', files: inTheWay }
      : { status: 'refused', reason: 'filesInTheWay', files: inTheWay };
  const left = [...sources.files.mine.keys(), ...added].filter(
    (file) => !removed.includes(file),
  );
  const plan = {
    written: [...changed.keys()].filter((file) => changed.get(file)),
    named: [...removed, ...emptiedFolders(removed, left)],
  };
  if (project.canChange && !(await project.canChange(plan)))
    return {
      status: applying ? 'halfway' : 'refused',
      reason: 'cannotMerge',
    };

  const incoming = await filesIn(project, commits.theirs);
  const files = Object.fromEntries(ids);
  const begun = { decisions: [...answers], files };
  await writeNote(project, { ...note, applying: begun });
  // From here on, a file that was edited meanwhile stops the rest. A name that
  // only changed its case is removed before it is written.
  for (const file of [...removed, ...plan.written]) {
    const bytes = await readExact(project, file);
    const next = changed.get(file) ?? null;
    if (isEqual(bytes, next)) continue;
    // A disk that ignores case can hold a file with the name in other letters.
    const isTaken = !bytes && (await lstatIfThere(fs, `${dir}/${file}`));
    if (isTaken || !isExpected(file, bytes))
      return { status: 'halfway', files: [file] };
    const isProgram = !own(file) && incoming.get(file)?.isProgram;
    if (next) await writeOne(project, file, next, isProgram);
    else await fs.promises.unlink(`${dir}/${file}`);
  }
  await removeEmptied(project, removed);

  const commit = await commitFiles(project, {
    from: { branch, commit: commits.mine, files: ids },
    message: `Merge ${description}`,
    author,
    merge: commits.theirs,
    // Without this, a later start could not tell this commit from another one.
    beforeMove: (made) =>
      writeNote(project, { ...note, applying: { ...begun, made } }),
  });
  if (commit.status !== 'committed' || commit.isIndexBehind)
    return { status: 'halfway', commit };
  await removeNote(project);
  return { status: 'applied' };
}

/**
 * Gives the files that were written back the text of the last commit. A file is
 * only touched when the answers explain what was written to it.
 * @returns The files that hold another text. They stay as they are.
 */
export async function putBack(project: ReviewProject): Promise<string[]> {
  const { git, fs, dir, gitdir } = project;
  const found = await readNote(project);
  if (found.status === 'none') return [];
  if (found.status === 'unreadable')
    throw new Error('The note of the pull cannot be read.');
  if (found.status === 'committed') throw new Error('The pull is committed.');
  const { applying, ...note } = found.note;
  if (!applying) return [];
  const tip = await tipOf(project, 'HEAD');
  if (!tip) throw new Error('The project has no commit.');
  const last = await filesIn(project, tip);
  const sources = await sourcesOf(project, note.commits);
  const plan = sources && (await planOf(project, sources, applying.decisions));
  // A name that only changed its case is removed before it is written.
  const files = Object.entries(applying.files).sort(
    ([one], [other]) => Number(last.has(one)) - Number(last.has(other)),
  );
  const textOf = async (file: string) => {
    const oid = last.get(file)?.id;
    return oid ? (await git.readBlob({ fs, dir, gitdir, oid })).blob : null;
  };
  // Nothing changes before all files could be read.
  for (const [file] of files) {
    await textOf(file);
    await readExact(project, file);
  }
  const left: string[] = [];
  const gone: string[] = [];
  for (const [file, id] of files) {
    const text = await textOf(file);
    const bytes = await readExact(project, file);
    const isCutShort = !text && bytes?.length === 0;
    if (isEqual(bytes, text)) {
      // The folder of a new file can be there without the file.
      if (!text) gone.push(file);
    } else if (
      plan?.ids.get(file) !== id ||
      (!isCutShort && (await idOf(project, bytes)) !== id)
    )
      left.push(file);
    else if (!text) {
      await fs.promises.unlink(`${dir}/${file}`);
      gone.push(file);
    } else if (bytes || !(await lstatIfThere(fs, `${dir}/${file}`)))
      await writeOne(project, file, text, last.get(file)?.isProgram);
    // The disk ignores case, and an edited file has the name in other letters.
    else if (!left.some((each) => each.toLowerCase() === file.toLowerCase()))
      left.push(file);
  }
  await removeEmptied(project, gone);
  if (found.status === 'open') await writeNote(project, note);
  else await removeNote(project);
  return left;
}

/** Ends a pull that waits for decisions. Its note is all that it has left. */
export async function endReview(project: ReviewProject): Promise<void> {
  const found = await readNote(project);
  // The note is the only way back to the files as they were.
  if ('note' in found && found.note.applying)
    throw new Error('Go back to your version first.');
  await removeNote(project);
}

/**
 * Reads the three versions, or gives null for a project that the review cannot
 * compare. A read that fails has the code of Git or of the disk.
 */
async function readComparable(project: ReviewProject, commits: Commits) {
  const { git, fs, dir, gitdir } = project;
  // Git would store other line ends than the ones that were checked.
  const path = 'core.autocrlf';
  if (String(await git.getConfig({ fs, dir, gitdir, path })) === 'true')
    return null;
  try {
    return await sourcesOf(project, commits);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error) throw error;
    console.warn('The review cannot compare this project', error);
    return null;
  }
}

/** What a pull did with files that both sides changed. */
export type StartOutcome =
  /** Everything could be combined without a question, and is committed. */
  | { status: 'pulled' }
  /** The note is written, and the author decides in Changes. */
  | { status: 'review' }
  /** The review cannot compare these versions. */
  | { status: 'refused'; reason: 'cannotReview' }
  | Extract<ApplyOutcome, { status: 'refused' }>;

/**
 * Starts the review of a pull in which both sides changed a file. The pull has
 * checked before that the project has no other changes and one common commit.
 */
export async function startReview(
  project: ReviewProject,
  { branch, commits, description }: Omit<PullNote, 'version' | 'applying'>,
): Promise<StartOutcome> {
  const { git, fs, dir, gitdir } = project;
  const sources = await readComparable(project, commits);
  if (!sources) return { status: 'refused', reason: 'cannotReview' };
  const { items, refusals } = review(sources, []);
  if (refusals.length)
    return {
      status: 'refused',
      reason: 'check',
      messages: refusals.map(({ message }) => message),
    };
  await writeNote(project, { version: 1, branch, commits, description });
  const author = await Promise.all(
    ['user.name', 'user.email'].map((path) =>
      git.getConfig({ fs, dir, gitdir, path }),
    ),
  );
  // Without a name the review asks for one, also when it has no question.
  if (items.length || !author.every(Boolean)) return { status: 'review' };
  const outcome = await applyReview(project, { commits, decisions: [] });
  if (outcome.status === 'applied') return { status: 'pulled' };
  if (outcome.status === 'halfway') return { status: 'review' };
  await removeNote(project);
  return outcome;
}

/**
 * Finds what a merge in Source Control can take from the review, because no
 * question is about it. The questions are answered with the own version, which
 * is what the review compares the rest with.
 */
function findSettled(
  sources: Sources,
  conflicts: string[],
): [string, Uint8Array | null][] {
  const { mine, theirs } = sources.files;
  const { items, target } = answerAll(sources, 'mine');
  const ends = [endWith(sources, 'mine'), endWith(sources, 'theirs')];
  const own = (file: string) => mine.get(file) ?? null;
  // A file under a third name has no conflict to go with, so both sides stay whole.
  const isElsewhere = ([file, bytes]: [string, Uint8Array | null]) =>
    !conflicts.includes(file) &&
    !isEqual(bytes, own(file)) &&
    !isEqual(bytes, theirs.get(file) ?? null);
  if (!target || [...target].some(isElsewhere)) return [];

  const folders = [...mine.keys(), ...theirs.keys()]
    .filter(manifest)
    .map((file) => file.slice(0, file.lastIndexOf('/') + 1));
  const courseOf = (file: string) =>
    folders.find((folder) => `${file}/`.startsWith(folder));
  const asked = new Set<string>();
  const askedCourses = new Set<string | undefined>();
  for (const { kind, covers, ...item } of items) {
    const places = [item.base, item.mine, item.theirs].flatMap((place) =>
      place ? [place.path] : [],
    );
    const files = [...places, ...Object.values(covers ?? {}).flat()];
    for (const file of files) asked.add(file);
    // The course file holds the answer to every other question.
    if (!['slide', 'file'].includes(kind) || new Set(places).size > 1)
      for (const file of files) askedCourses.add(courseOf(file));
  }
  return conflicts
    .filter((file) => !asked.has(file) && !askedCourses.has(courseOf(file)))
    .flatMap((file) => {
      const [bytes, other] = ends.map((left) => left.get(file) ?? null);
      // A question can be about more than its own file, such as a title.
      return isEqual(bytes, other) ? [[file, bytes]] : [];
    });
}

/** Brings in the commit of the remote, or lets the author decide in Changes. */
export async function pullIncoming(
  {
    filesOf,
    onChange,
    ...project
  }: ReviewProject &
    Pick<Parameters<typeof applyIncoming>[0], 'filesOf' | 'onChange'>,
  incoming: Incoming,
  { branch, attemptMerge }: { branch: string; attemptMerge: boolean },
): Promise<PullOutcome> {
  if (await hasOpenReview(project))
    return { status: 'refused', reason: 'openReview' };

  let sources: Sources | null = null;
  const combine = async ({
    commits,
    canResolve,
  }: BothSides): Promise<PullOutcome | null> => {
    if (attemptMerge) {
      sources = await readComparable(project, commits);
      // Only what the review combines without a question skips Source Control.
      if (!sources || !review(sources, []).target) return null;
    }
    onChange?.();
    const { description } = incoming;
    const outcome = await startReview(project, {
      branch,
      commits,
      description,
    });
    if (outcome.status !== 'refused') return outcome;
    if (outcome.reason === 'cannotReview')
      return canResolve
        ? outcome
        : { status: 'refused', reason: 'cannotMerge' };
    if ('files' in outcome || 'messages' in outcome) return outcome;
    const { reason } = outcome;
    if (reason === 'openMerge') return { status: 'refused', reason };
    return reason === 'undecided' || reason === 'outdated'
      ? { status: 'refused', reason: 'otherBranch' }
      : { status: 'refused', reason: 'cannotMerge' };
  };
  /** Settles the files that nobody has touched since the merge wrote them. */
  const settle = async (conflicts: string[], marked: Set<string>) => {
    if (!sources) return conflicts;
    const { mine, theirs } = sources.files;
    const settled = findSettled(sources, conflicts);
    const unmerged = await findUnmerged(project);
    const added: string[] = [];
    const removed: string[] = [];
    for (const [file, bytes] of settled) {
      const found = await readExact(project, file);

      const isAsLeft =
        !found ||
        marked.has(new TextDecoder().decode(found)) ||
        [mine, theirs].some((side) => sameBytes(side.get(file), found));
      if (!isAsLeft || !unmerged.includes(file)) continue;
      (bytes ? added : removed).push(file);
      if (bytes) await writeOne(project, file, bytes);
      else if (found)
        await project.fs.promises.unlink(`${project.dir}/${file}`);
    }
    await stageTogether(project, { added, removed }, { force: true });
    return conflicts.filter((file) => ![...added, ...removed].includes(file));
  };
  const outcome = await applyIncoming(
    { ...project, filesOf, onChange, combine, settle },
    incoming,
    { branch },
  );
  // A note about other commits is over once the project has moved on.
  if (outcome.status === 'pulled' || outcome.status === 'conflicts')
    await removeNote(project);
  return outcome;
}
