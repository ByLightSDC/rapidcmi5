import { flattenTree, INode } from 'react-accessible-treeview';
import type { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { join } from 'path-browserify';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';

// this pair ensures we always know what file system type and what the repo name is
// when acting upon the file system
export type RepoAccessObject = {
  fileSystemType: fsType;
  repoName: string;
  /**
   * Tells the picked folders of a browser apart, which can have the same name.
   * It lasts while the folder is open. Other projects have none.
   */
  folderKey?: string;
};

/** The path of a project in the file system of the editor. */
export const getRepoPath = (r: RepoAccessObject) =>
  join('/', r.fileSystemType, r.folderKey ?? '', r.repoName);

export interface Course {
  basePath: string;
  /** The listing can show the title without keeping the whole course in memory. */
  courseTitle?: string;
  /** The file of the course is there, but cannot be read. */
  isUnreadable?: boolean;
  courseData?: CourseData | null;
}
export interface FileState {
  directoryTree: INode<IFlatMetadata>[];
  selectedFile: string | null;
  clipBoard: string | null;
  selectedCourse: Course | null;
  availableCourses: Course[];

  fileContent: Uint8Array | string | null;
  fileType: string | null;
  currentWorkingDir: string;
  lastSelectedPath: string;
}

// the file system path for the particular mount type
export enum fsType {
  inBrowser = 'inBrowser',
  localFileSystem = 'localFileSystem',
}

export const initFileState: FileState = {
  directoryTree: flattenTree({ name: '', id: 1, children: [] }),
  selectedFile: null,
  selectedCourse: null,
  fileContent: null,
  fileType: null,
  clipBoard: null,
  currentWorkingDir: '/',
  lastSelectedPath: '/',
  availableCourses: [],
};
