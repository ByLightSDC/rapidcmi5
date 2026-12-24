import type { BrowserStore } from '../browserStore';
import type { FileSystemObject } from '../fileSystem';

/** Browser projects that are kept in a file system of the test. */
export function projectsOn(fs: () => FileSystemObject) {
  const projects = {
    mount: { name: 'projects' },
    save: (work: (files: FileSystemObject) => Promise<unknown>) => work(fs()),
    read: (work: () => Promise<unknown>) => work(),
    close: jest.fn(),
  };
  return projects as unknown as BrowserStore;
}
