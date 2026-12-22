import { formatRelativeTime } from '@rapid-cmi5/ui';
import type { LastBackup, OpenProject } from './hostOptions';

// A browser does not confirm a download, so that copy is only called requested.
const copies: Record<LastBackup['how'], string> = {
  requested: 'Backup requested',
  saved: 'Backup saved',
  pushed: 'Pushed',
};

/**
 * Says when the last copy was made elsewhere. A project that lives only in the
 * browser also says that there is none, because clearing site data deletes it.
 */
export function backupText({
  destination,
  lastBackup,
}: Pick<OpenProject, 'destination' | 'lastBackup'>) {
  if (lastBackup) {
    const when = formatRelativeTime(lastBackup.at);
    return `${copies[lastBackup.how]} ${when.charAt(0).toLowerCase()}${when.slice(1)}`;
  }
  return destination.kind === 'browser' ? 'No backup yet' : undefined;
}
