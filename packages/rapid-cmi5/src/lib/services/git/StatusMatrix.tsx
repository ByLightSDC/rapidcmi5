export const stagedStatuses = [
  'staged',
  'added',
  'deleted_staged',
  'deleted_staged_with_changes',
  'deleted_staged_with_rename',
];

export const isDeletedStatus = (status: FileStatus) =>
  [
    'deleted_unstaged',
    'deleted_staged',
    'deleted_staged_with_changes',
    'deleted_staged_with_rename',
  ].includes(status);

export type FileStatus =
  | 'untracked'
  | 'modified'
  | 'added'
  | 'added_with_changes'
  | 'unmodified'
  | 'staged'
  | 'staged_with_changes'
  | 'deleted_unstaged'
  | 'deleted_staged'
  | 'deleted_staged_with_changes'
  | 'deleted_staged_with_rename'
  | 'added_then_deleted'
  | 'unknown';

export const getFileStatus = (
  HEAD: number,
  WORKDIR: number,
  STAGE: number,
): FileStatus => {
  if (HEAD === 0 && WORKDIR === 2 && STAGE === 0) return 'untracked'; // New, untracked
  if (HEAD === 0 && WORKDIR === 2 && STAGE === 2) return 'added'; // Added, staged
  if (HEAD === 0 && WORKDIR === 2 && STAGE === 3) return 'added_with_changes'; // Added, staged, with unstaged changes
  if (HEAD === 1 && WORKDIR === 1 && STAGE === 1) return 'unmodified'; // Unmodified
  if (HEAD === 1 && WORKDIR === 2 && STAGE === 1) return 'modified'; // Modified, unstaged
  if (HEAD === 1 && WORKDIR === 2 && STAGE === 2) return 'staged'; // Modified, staged
  if (HEAD === 1 && WORKDIR === 2 && STAGE === 3) return 'staged_with_changes'; // Modified, staged, with unstaged changes
  // The staged edit is listed even when the file on disk is back to its last
  // commit, so the author can stage or revert it before a commit.
  if (HEAD === 1 && WORKDIR === 1 && STAGE === 3) return 'staged_with_changes';
  if (HEAD === 1 && WORKDIR === 0 && (STAGE === 1 || STAGE === 3))
    return 'deleted_unstaged';
  if (HEAD === 1 && WORKDIR === 0 && STAGE === 0) return 'deleted_staged'; // Deleted, staged
  if (HEAD === 0 && WORKDIR === 0 && STAGE === 3) return 'added_then_deleted';
  if (HEAD === 1 && WORKDIR === 2 && STAGE === 0)
    return 'deleted_staged_with_changes'; // Deleted, staged, with unstaged-modified changes (new file of the same name)
  if (HEAD === 1 && WORKDIR === 1 && STAGE === 0)
    return 'deleted_staged_with_rename'; // Deleted, staged, with unstaged rename

  return 'unknown'; // Default fallback
};

type GitStatus =
  | 'ignored'
  | 'unmodified'
  | '*modified'
  | '*deleted'
  | '*added'
  | 'absent'
  | 'modified'
  | 'deleted'
  | 'added'
  | '*unmodified'
  | '*absent'
  | '*undeleted'
  | '*undeletemodified';

export function mapGitStatus(status: GitStatus): FileStatus {
  switch (status) {
    case 'ignored':
      return 'unknown'; // or return 'ignored' if you support it
    case 'unmodified':
      return 'unmodified';
    case '*added':
      return 'untracked'; // untracked, not staged
    case 'added':
      return 'added'; // staged new file
    case '*modified':
      return 'modified'; // unstaged mods
    case 'modified':
      return 'staged'; // staged mods
    case '*deleted':
      return 'deleted_unstaged'; // removed in WD, not staged
    case 'deleted':
      return 'deleted_staged'; // removed, staged
    case '*unmodified':
      // The index holds an edit that the file on disk no longer has.
      return 'staged_with_changes';
    case '*undeleted':
      return 'deleted_staged_with_rename'; // index deleted, WD still has file
    case '*undeletemodified':
      return 'deleted_staged_with_changes'; // index deleted, WD has modified file
    case '*absent':
      return 'added_then_deleted'; // present only in index (index differs)
    case 'absent':
      return 'unknown'; // nowhere (HEAD/WD/index)
    default:
      return 'unknown';
  }
}
