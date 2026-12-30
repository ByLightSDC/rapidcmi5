import type { CommitOutcome, LeftOut } from './commitRules';
import type { ApplyOutcome } from './pullReview';
import type { MergeOutcome, PullOutcome } from './pullRules';

export const sourceControlHelp =
  'Turn on Developer tools in Settings to see Source Control.';

export function withSourceControlHelp(message: string, developerTools = true) {
  return developerTools ? message : `${message} ${sourceControlHelp}`;
}

export const signInRefusedMessages = {
  401: 'The credentials provided are invalid; authentication has failed.',
  403: 'The credentials provided do not have proper access; authorization has failed. Please give the personal access token proper repository access.',
};

export const openMergeMessage =
  'A merge is waiting to be finished. Fix the files with conflicts, stage them, and click "Merge Changes".';

/** The choice in the pull dialog that leaves conflicts to Source Control. */
export const inSourceControlLabel = 'Resolve conflicts in Source Control';

export const openReviewMessage =
  'A pull is waiting for your decisions. Finish or end it in Changes, then try again.';

export const outdatedReviewMessage =
  'The project has other commits now, so the decisions were dropped. Pull again.';

export const olderMergeMessage =
  'An older version left changes without recording which commit it was merging. Your files are still here. Resolve any conflicts, stage the changes and commit your files. Then pull again.';

const otherBranchMessage =
  'The project is on another branch now, so nothing was changed. Open the project again, then try again.';

const changesView = (developerTools: boolean) =>
  developerTools ? 'Source Control' : 'Changes';

/** Names files, but not so many that the reason for them is lost. */
function nameFiles(files: string[], limit = 10) {
  const shown = files.slice(0, limit).join(', ');
  return files.length > limit
    ? `${shown} and ${files.length - limit} more`
    : shown;
}

/** Why a pull did not bring the project up to date, or null when it did. */
export function pullFailure(
  outcome: PullOutcome,
  isElectron: boolean,
  developerTools = true,
): string | null {
  switch (outcome.status) {
    case 'pulled':
    case 'upToDate':
    case 'review':
      return null;
    case 'conflicts':
      return withSourceControlHelp(
        [
          `These files have changes on both sides: ${nameFiles(outcome.files)}.`,
          'The merge conflicts will be displayed in the file status tab.',
          'Please manually fix the files by clicking the red merge conflict button.',
          'Once complete, click the "Merge Changes" button to finalize the merge.',
        ].join('\n'),
        developerTools,
      );
    case 'signInRefused':
      return signInRefusedMessages[outcome.code];
    case 'notFound':
      return 'The repository could not be found or you do not have permission to view it';
    case 'refused':
      switch (outcome.reason) {
        case 'deletedAdditions':
          return withSourceControlHelp(
            `These new files were deleted after staging: ${nameFiles(outcome.files)}. Nothing was pulled. Git still has the staged copies. Restore any files you want to keep, or tick their rows in Source Control to clear them from staging. Then pull again.`,
            developerTools,
          );
        case 'changedFiles':
          return `These files have changes that are not committed: ${nameFiles(outcome.files)}. Nothing was pulled. Commit the changes or undo them, then pull again.`;
        case 'filesInTheWay':
          return `The pull would write over these files, which are not in Git: ${nameFiles(outcome.files)}. Nothing was pulled. Move or commit them, then pull again.`;
        case 'folderRefuses':
          return `The folder "${outcome.folder}" does not allow new files, and the pull needs to create one there. Nothing was pulled. Allow this for your account and pull again.`;
        case 'openMerge':
          return withSourceControlHelp(openMergeMessage, developerTools);
        case 'openReview':
          return openReviewMessage;
        case 'cannotReview':
          return withSourceControlHelp(
            `The app cannot compare your version and the remote version of this project, so nothing was pulled. You can still merge them by hand: pull again with "${inSourceControlLabel}" checked.`,
            developerTools,
          );
        case 'check':
          return withSourceControlHelp(
            [
              ...outcome.messages.map((message) =>
                // No pull is open yet that the author could end.
                message.replace(
                  ' End the pull to keep everything as it was.',
                  '',
                ),
              ),
              `To do that, pull again with "${inSourceControlLabel}" checked.`,
            ].join('\n'),
            developerTools,
          );
        case 'cannotMerge':
          return isElectron
            ? 'The app cannot combine these changes. Nothing was pulled. Open the project folder in another Git program and pull there.'
            : 'The app cannot combine these changes. Nothing was pulled. Clone the remote into a new folder and copy your changes into it. Keep the original project until you have checked the new copy.';
        case 'otherBranch':
          return otherBranchMessage;
        case 'otherCommit':
          return `Another program made a commit in this project meanwhile, so the pull was stopped. That commit is kept. Look at the changes in ${changesView(developerTools)}, then pull again.`;
      }
  }
}

/** Why the decisions of a pull were not applied, or null when they were. */
export function applyFailure(
  outcome: ApplyOutcome,
  isElectron: boolean,
  developerTools = true,
): string | null {
  if (outcome.status === 'applied') return null;
  if (outcome.status === 'halfway') {
    const start = 'Your decisions were not applied to the end.';
    const written = 'Some files already hold the result of your decisions.';
    const wayBack = 'or choose "Go back to my version" to end the pull later.';
    if ('files' in outcome)
      return `${start} Another program changed these files meanwhile: ${nameFiles(outcome.files)}. ${written} Undo the other changes and apply again, ${wayBack}`;
    if ('reason' in outcome)
      return `${start} The app cannot change some of the files now. ${written} Close other programs that use them and apply again, ${wayBack}`;
    const { commit } = outcome;
    // The files are written, so this must not say that nothing was changed.
    if (commit.status === 'refused' && commit.reason === 'otherBranch')
      return `${start} The project is on another branch now, so nothing was committed.`;
    return `${start} ${commitFailure(commit, developerTools) ?? commitWarning(commit, developerTools) ?? ''}`.trim();
  }
  switch (outcome.reason) {
    case 'changedFiles':
      return withSourceControlHelp(
        `These files have changed since the pull: ${nameFiles(outcome.files)}. Nothing was applied. Undo their changes in Source Control, then apply again. To keep them, end the pull, commit them and pull again.`,
        developerTools,
      );
    case 'filesInTheWay':
      return `Your decisions would write over these files, which are not in Git: ${nameFiles(outcome.files)}. Nothing was applied. Move them, then apply again.`;
    case 'check':
      return withSourceControlHelp(outcome.messages.join('\n'), developerTools);
    case 'openMerge':
      return withSourceControlHelp(openMergeMessage, developerTools);
    case 'undecided':
      return 'A decision is still missing, so nothing was applied.';
    case 'outdated':
      return outdatedReviewMessage;
    case 'unreadable':
      return 'The app cannot tell any more what your decisions lead to, so nothing was applied. Go back to your version if some files were written already. Then end the pull and pull again.';
    case 'cannotMerge':
      return isElectron
        ? 'The app cannot change some of the files now. Nothing was applied. Close other programs that use them, then apply again.'
        : 'The app cannot change some of the files now. Nothing was applied. Try again.';
  }
}

/** Says that an index which another program changed was left as it is. */
export const notStagedMessage = (files: string[], developerTools = true) =>
  withSourceControlHelp(
    `Your decisions are committed. Another program changed the list of staged files meanwhile, so the app left it alone. Stage these files in Source Control, then choose "Apply again" in Changes. Until then, a commit would take them back: ${files.join(', ')}.`,
    developerTools,
  );

/** Names the files that the way back to the own version did not touch. */
export const notPutBackMessage = (files: string[], developerTools = true) =>
  `These files hold another text than the app can explain and stay as they are: ${files.join(', ')}. Check them in ${changesView(developerTools)}.`;

/** Why a merge was not finished, or null when it was. */
export function mergeRefusal(outcome: MergeOutcome): string | null {
  if (outcome.status === 'merged') return null;
  switch (outcome.reason) {
    case 'olderMerge':
      return olderMergeMessage;
    case 'noMerge':
      return 'There is no merge to finish.';
    case 'unresolved':
      return `Fix and stage these files first: ${nameFiles(outcome.files)}.`;
    case 'otherBranch':
      return otherBranchMessage;
  }
}

/** Why a commit was not made, or null when nothing is left to do. */
export function commitFailure(
  outcome: CommitOutcome,
  developerTools = true,
): string | null {
  switch (outcome.status) {
    case 'committed':
    case 'nothingToCommit':
      return null;
    case 'notConfirmed':
      return withSourceControlHelp(
        'Could not confirm the commit. Open the project again and check its history before you commit again.',
        developerTools,
      );
    case 'refused':
      switch (outcome.reason) {
        case 'openMerge':
          return withSourceControlHelp(openMergeMessage, developerTools);
        case 'openReview':
          return openReviewMessage;
        case 'noBranch':
          return 'The project has no branch open, so nothing was committed. Check out a branch, then try again.';
        case 'otherBranch':
          return otherBranchMessage;
        case 'otherCommit':
          return 'Another program changed the branch, so nothing was committed. Check the list of changes, then commit again.';
        case 'unresolved':
          return withSourceControlHelp(
            `Fix and stage these files first: ${nameFiles(outcome.files)}.`,
            developerTools,
          );
        case 'stagedDiffers':
          return withSourceControlHelp(
            outcome.files.length === 1
              ? `The staged content of ${outcome.files[0]} differs from the file on disk. Tick its row in Source Control to stage it before committing.`
              : `The staged content of ${nameFiles(outcome.files)} differs from the files on disk. Tick their rows in Source Control to stage them before committing.`,
            developerTools,
          );
        case 'stagedAsDeleted':
          return withSourceControlHelp(
            `Staged as deleted, but still in the project: ${nameFiles(outcome.files)}. Nothing was committed. To keep these files, untick their rows in Source Control. To delete them, leave the rows ticked. Then commit there.`,
            developerTools,
          );
        case 'stagedAgain':
          return withSourceControlHelp(
            `Another program has staged another version of these files since they were saved: ${nameFiles(outcome.files)}. Nothing was committed. Untick and tick their rows in Source Control to use the files as they are on disk, then commit there.`,
            developerTools,
          );
        case 'changed':
          return `Changed since you were shown the list: ${nameFiles(outcome.files)}. Nothing was committed. Check the list of changes, then commit again.`;
      }
  }
}

/** What the author still has to do after a commit, or null when that is nothing. */
export const commitWarning = (
  outcome: CommitOutcome,
  developerTools = true,
): string | null =>
  outcome.status === 'committed' && outcome.isIndexBehind
    ? withSourceControlHelp(
        'The commit is made, but Git could not update its list of staged files, so Source Control still shows the files of this commit. Click the checkbox of each of them there once before you commit again.',
        developerTools,
      )
    : null;

/** Which staged files a save did not commit, or null when there are none. */
export function leftOutMessage(
  outcome: CommitOutcome | undefined,
  course?: string,
  developerTools = true,
): string | null {
  if (outcome?.status !== 'committed' && outcome?.status !== 'nothingToCommit')
    return null;
  return describeLeftOut(
    outcome,
    'These staged files are not in the commit, because they were not staged in the editor',
    developerTools,
    (files) => nameByCourse(files, course),
  );
}

/**
 * Which staged files a save is about to leave out of its commit, or null when
 * there are none. The author decides by this list, so it names all of them.
 */
export const stayOutMessage = (
  leftOut: LeftOut,
  course?: string,
  developerTools = true,
) =>
  describeLeftOut(
    leftOut,
    'These staged files stay out of the commit unless this save changes them, because they were not staged in the editor',
    developerTools,
    (files) => nameByCourse(files, course, Infinity),
  );

function describeLeftOut(
  { leftOut, gone }: LeftOut,
  reason: string,
  developerTools: boolean,
  name: (files: string[]) => string,
): string | null {
  const parts = [
    leftOut?.length && `${reason}: ${name(leftOut)}. ${commitThereAdvice}`,
    // A commit in Source Control does not take these files either.
    gone?.length &&
      `These new files were deleted after staging and are in no commit: ${name(gone)}. Git still has the staged copies. Restore any files you want to keep, or tick their rows in Source Control to clear them from staging.`,
  ].filter(Boolean);
  return parts.length
    ? withSourceControlHelp(parts.join(' '), developerTools)
    : null;
}

const commitThereAdvice =
  'To commit them, check that their rows are ticked in Source Control, then commit there.';

/** Names the files of the open course first, as the author works on those. */
function nameByCourse(files: string[], course?: string, limit?: number) {
  const isInCourse = (file: string) =>
    !!course && file.startsWith(`${course}/`);
  const own = files.filter(isInCourse);
  const rest = files.filter((file) => !isInCourse(file));
  return [
    own.length && `from this course: ${nameFiles(own, limit)}`,
    rest.length &&
      `${own.length ? 'from elsewhere: ' : ''}${nameFiles(rest, limit)}`,
  ]
    .filter(Boolean)
    .join('; ');
}
