import type { CommitOutcome } from './commitRules';
import type { MergeOutcome, PullOutcome } from './pullRules';

export const signInRefusedMessages = {
  401: 'The credentials provided are invalid; authentication has failed.',
  403: 'The credentials provided do not have proper access; authorization has failed. Please give the personal access token proper repository access.',
};

export const openMergeMessage =
  'A merge is waiting to be finished. Fix the files with conflicts, stage them, and click "Merge Changes".';

export const olderMergeMessage =
  'An older version left changes without recording which commit it was merging. Your files are still here. Resolve any conflicts, stage the changes and commit your files. Then pull again with "Attempt Merge with Conflicts" checked.';

const otherBranchMessage =
  'The project is on another branch now, so nothing was changed. Open the project again, then try again.';

/** Names files, but not so many that the reason for them is lost. */
function nameFiles(files: string[]) {
  const shown = files.slice(0, 10).join(', ');
  return files.length > 10 ? `${shown} and ${files.length - 10} more` : shown;
}

/** Why a pull did not bring the project up to date, or null when it did. */
export function pullFailure(
  outcome: PullOutcome,
  isElectron: boolean,
): string | null {
  switch (outcome.status) {
    case 'pulled':
    case 'upToDate':
      return null;
    case 'conflicts':
      return [
        `These files have changes on both sides: ${nameFiles(outcome.files)}.`,
        'The merge conflicts will be displayed in the file status tab.',
        'Please manually fix the files by clicking the red merge conflict button.',
        'Once complete, click the "Merge Changes" button to finalize the merge.',
      ].join('\n');
    case 'signInRefused':
      return signInRefusedMessages[outcome.code];
    case 'notFound':
      return 'The repository could not be found or you do not have permission to view it';
    case 'refused':
      switch (outcome.reason) {
        case 'deletedAdditions':
          return `These new files were deleted after staging: ${nameFiles(outcome.files)}. Nothing was pulled. Git still has the staged copies. Restore any files you want to keep, or tick their rows in Source Control to clear them from staging. Then pull again.`;
        case 'changedFiles':
          return `These files have changes that are not committed: ${nameFiles(outcome.files)}. Nothing was pulled. Commit the changes or undo them, then pull again.`;
        case 'filesInTheWay':
          return `The pull would write over these files, which are not in Git: ${nameFiles(outcome.files)}. Nothing was pulled. Move or commit them, then pull again.`;
        case 'folderRefuses':
          return `The folder "${outcome.folder}" does not allow new files, and the pull needs to create one there. Nothing was pulled. Allow this for your account and pull again.`;
        case 'openMerge':
          return openMergeMessage;
        case 'diverged':
          return 'The remote has commits that you do not have, and you have commits that it does not have, so nothing was pulled. To bring both together, pull again with "Attempt Merge with Conflicts" checked.';
        case 'cannotMerge':
          return isElectron
            ? 'The app cannot combine these changes. Nothing was pulled. Open the project folder in another Git program and pull there.'
            : 'The app cannot combine these changes. Nothing was pulled. Clone the remote into a new folder and copy your changes into it. Keep the original project until you have checked the new copy.';
        case 'otherBranch':
          return otherBranchMessage;
      }
  }
}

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
export function commitFailure(outcome: CommitOutcome): string | null {
  switch (outcome.status) {
    case 'committed':
    case 'nothingToCommit':
      return null;
    case 'notConfirmed':
      return 'Could not confirm the commit. Open the project again and check its history before you commit again.';
    case 'refused':
      switch (outcome.reason) {
        case 'openMerge':
          return openMergeMessage;
        case 'noBranch':
          return 'The project has no branch open, so nothing was committed. Check out a branch, then try again.';
        case 'otherBranch':
          return otherBranchMessage;
        case 'otherCommit':
          return 'Another program changed the branch, so nothing was committed. Check the list of changes, then commit again.';
        case 'unresolved':
          return `Fix and stage these files first: ${nameFiles(outcome.files)}.`;
        case 'stagedDiffers':
          return outcome.files.length === 1
            ? `The staged content of ${outcome.files[0]} differs from the file on disk. Tick its row in Source Control to stage it before committing.`
            : `The staged content of ${nameFiles(outcome.files)} differs from the files on disk. Tick their rows in Source Control to stage them before committing.`;
        case 'stagedAsDeleted':
          return `Staged as deleted, but still in the project: ${nameFiles(outcome.files)}. Nothing was committed. To keep these files, untick their rows in Source Control. To delete them, leave the rows ticked. Then commit there.`;
        case 'changed':
          return `Changed since you were shown the list: ${nameFiles(outcome.files)}. Nothing was committed. Check the list of changes, then commit again.`;
      }
  }
}

/** What the author still has to do after a commit, or null when that is nothing. */
export const commitWarning = (outcome: CommitOutcome): string | null =>
  outcome.status === 'committed' && outcome.isIndexBehind
    ? 'The commit is made, but Git could not update its list of staged files, so Source Control still shows the files of this commit. Click the checkbox of each of them there once before you commit again.'
    : null;
