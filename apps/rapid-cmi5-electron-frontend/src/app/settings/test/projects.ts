import type { OpenProject } from '@rapid-cmi5/react-editor';

const threeDaysAgo = new Date(
  Date.now() - 3 * 24 * 60 * 60 * 1000,
).toISOString();

/** One open project for each place it can live in, as the editor describes it. */
export const projects = {
  browser: {
    name: 'Network foundations',
    destination: { kind: 'browser' },
    chipText: 'Kept only in this browser',
    sentence:
      'Kept only in this browser. Clearing site data deletes it. Download a backup to keep a copy.',
    saving: 'on-save',
    lastBackup: { at: threeDaysAgo, how: 'requested' },
    storageNote: 'This browser may clear the project when space runs low.',
  },
  folder: {
    name: 'Network foundations',
    destination: { kind: 'folder', folderName: 'network' },
    chipText: 'Folder · network',
    sentence:
      'Saved to the folder you chose. The browser asks for permission again in a new session.',
    saving: 'on-save',
  },
  desktop: {
    name: 'Network foundations',
    destination: {
      kind: 'desktop',
      folderName: 'network',
      fullPath: '/home/author/RapidCMI5/localFileSystem/network',
    },
    chipText: 'On this computer · network',
    sentence: 'Saved in your RapidCMI5 folder as network.',
    saving: 'on-save',
  },
} satisfies Record<string, OpenProject>;
