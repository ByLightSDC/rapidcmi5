import { formatRelativeTime } from '@rapid-cmi5/ui';
import type {
  LastBackup,
  OpenProject,
  ProjectDestination,
} from './hostOptions';

// A browser does not confirm a download, so that copy is only called requested.
const copies: Record<LastBackup['how'], string> = {
  requested: 'Backup requested',
  saved: 'Backup saved',
  pushed: 'Pushed',
};

/**
 * Says when the last copy was made elsewhere. A project that lives only in the
 * browser also says that none was made yet, because clearing site data deletes it.
 */
export function backupText({
  destination,
  lastBackup,
}: Pick<OpenProject, 'destination' | 'lastBackup'>) {
  if (lastBackup) {
    const when = formatRelativeTime(lastBackup.at);
    return `${copies[lastBackup.how]} ${when.charAt(0).toLowerCase()}${when.slice(1)}`;
  }
  return lastBackup === null && destination.kind === 'browser'
    ? 'No backup yet'
    : undefined;
}

const places: Record<
  ProjectDestination['kind'],
  (folderName: string) => Pick<OpenProject, 'chipText' | 'sentence'>
> = {
  browser: () => ({
    chipText: 'Kept only in this browser',
    sentence: 'Kept only in this browser. Clearing site data deletes it.',
  }),
  folder: (folderName) => ({
    chipText: `Folder · ${folderName}`,
    sentence:
      'This project is in a folder you chose. The browser asks for permission again in a new session.',
  }),
  desktop: (folderName) => ({
    chipText: `On this computer · ${folderName}`,
    sentence: `This project is in your RapidCMI5 folder as ${folderName}.`,
  }),
};

/** Describes a project that is saved with the Save button. */
export function describeProject(
  name: string,
  destination: ProjectDestination,
): OpenProject {
  return {
    name,
    destination,
    ...places[destination.kind](name),
    saving: 'on-save',
  };
}
