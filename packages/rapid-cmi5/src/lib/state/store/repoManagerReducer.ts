import { createAsyncThunk, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { flattenTree } from 'react-accessible-treeview';
import { RootState } from './store';
import { getRepoPath } from '../../services/git/gitOperations';
import type { FolderStruct } from '@rapid-cmi5/cmi5-build-common';
import {
  Course,
  FileState,
  fsType,
  initFileState,
  RepoAccessObject,
} from '../../services/storage/repository';
import { unsavedFile } from '../../services/storage/unsavedText';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import { resetPersistance } from '@rapid-cmi5/ui';
import { slugifyPath } from '../../services/course/useCourseOperationsUtils';

export type { Course, FileState, RepoAccessObject };
export { fsType, initFileState };

export enum LoadingState {
  loaded = 'Loaded',
  loadingRepo = 'Loading Repo',
  cloningRepo = 'Cloning Repo',
  choosingFolder = 'Choosing Folder',
  openingRepo = 'Opening Repo',
  creatingRepo = 'Creating Repo',
}

export interface RepoState {
  repoAccessObject: RepoAccessObject | null;
  fileSystemType: fsType;
  currentBranch: string | null;
  allBranches: string[];
  availableRepos: string[];
  fileState: FileState;
  loadingState: LoadingState;
  /** How many actions have ended that can have changed the project. */
  endedActions: number;
}

export const initialState: RepoState = {
  repoAccessObject: null,
  currentBranch: null,
  allBranches: [],
  availableRepos: [],
  fileState: initFileState,
  fileSystemType: fsType.inBrowser,
  loadingState: LoadingState.loaded,
  endedActions: 0,
};

const isOpenProject = ({ repoAccessObject }: RepoState, r: RepoAccessObject) =>
  repoAccessObject !== null && getRepoPath(repoAccessObject) === getRepoPath(r);

export const repoManagerSlice = createSlice({
  name: 'repoManager',
  initialState,
  reducers: {
    addRepo: (state, action: PayloadAction<string>) => {
      state.availableRepos.push(action.payload);
    },
    removeRepo: (state, action: PayloadAction<string>) => {
      state.availableRepos = state.availableRepos.filter(
        (repo) => repo !== action.payload,
      );
    },
    countEndedAction: (state) => {
      state.endedActions++;
    },
    setLoadingState: (state, action: PayloadAction<LoadingState>) => {
      state.loadingState = action.payload;
    },
    // A picked folder needs its whole place, because its name does not tell it
    // apart from another folder.
    setCurrentRepo: (
      state,
      { payload }: PayloadAction<RepoAccessObject | string | null>,
    ) => {
      const { fileSystemType } = state.repoAccessObject ?? state;
      state.fileState = initFileState;
      if (!payload) {
        state.repoAccessObject = null;
        return;
      }
      state.repoAccessObject =
        typeof payload === 'string'
          ? { fileSystemType, repoName: payload }
          : payload;
    },
    setCurrentFileSystemType: (state, action: PayloadAction<fsType>) => {
      state.fileSystemType = action.payload;
      state.fileState = initFileState;
      state.repoAccessObject = null;
    },
    renameCurrentCourse: (state, action: PayloadAction<string>) => {
      const newName = action.payload;
      const selected = state.fileState.selectedCourse;

      if (!selected) return;

      const oldBasePath = selected.basePath;
      const cleanedCourseName = slugifyPath(newName);

      const courseIndex = state.fileState.availableCourses.findIndex(
        (c) => c.basePath === oldBasePath,
      );

      selected.basePath = cleanedCourseName;
      selected.courseTitle = newName;
      if (selected.courseData?.courseTitle) {
        selected.courseData.courseTitle = newName;
      }

      if (courseIndex !== -1) {
        state.fileState.availableCourses[courseIndex] = { ...selected };
      }
    },
    pushCourseList: (state, action: PayloadAction<Course>) => {
      const { availableCourses } = state.fileState;
      const { basePath } = action.payload;
      // A paste can have listed a new course already, while it was written.
      const at = availableCourses.findIndex((c) => c.basePath === basePath);
      if (at === -1) availableCourses.push(action.payload);
      else availableCourses[at] = action.payload;
    },
    selectCourse: (state, action: PayloadAction<Course>) => {
      state.fileState.selectedCourse = action.payload;
    },
    unselectCourse: (state, action: PayloadAction<void>) => {
      state.fileState.selectedCourse = null;
    },
    setCourseList: (state, action: PayloadAction<Course[]>) => {
      state.fileState.availableCourses = action.payload;
    },
    setLastSelectedPath: (state, action: PayloadAction<string>) => {
      state.fileState.lastSelectedPath = action.payload;
    },
    setSelectedFile: (state, action: PayloadAction<string | null>) => {
      state.fileState.selectedFile = action.payload;
    },
    setClipBoard: (state, action: PayloadAction<string>) => {
      state.fileState.clipBoard = action.payload;
    },
    setCurrentWorkingDir: (state, action: PayloadAction<string>) => {
      state.fileState.currentWorkingDir = action.payload;
    },
    setCurrentBranch: (state, action: PayloadAction<string | null>) => {
      state.currentBranch = action.payload;
    },
    setAllBranches: (state, action: PayloadAction<string[]>) => {
      state.allBranches = action.payload;
    },
    setFileContent: (
      state,
      action: PayloadAction<{
        content: Uint8Array | string | null;
        type: string | null;
      }>,
    ) => {
      state.fileState.fileContent = action.payload.content;
      state.fileState.fileType = action.payload.type;
    },
  },
  extraReducers(builder) {
    // The last tree stays until the new one is read, so it does not disappear
    // for the author at each file action. Opening another project empties it,
    // and a read of the project before it can still end after that.
    builder
      .addCase(recalculateFileTree.fulfilled, (state, action) => {
        if (!isOpenProject(state, action.meta.arg)) return;
        state.fileState.directoryTree = action.payload;
      })
      .addCase(recalculateFileTree.rejected, (state, action) => {
        if (!isOpenProject(state, action.meta.arg)) return;
        state.fileState.directoryTree = [
          { name: 'Root', id: '/', children: [], isBranch: true, parent: null },
        ];
      });

    builder.addCase(resetPersistance, () => {
      return { ...initialState };
    });
  },
});

export const recalculateFileTree = createAsyncThunk.withTypes<{
  state: { repoManager: RepoState };
}>()(
  'repoManager/recalculateFileTree',
  async (r: RepoAccessObject, { dispatch, getState, rejectWithValue }) => {
    try {
      const gitFs = getFsInstance();

      const state = getState();
      const selectedFile = state.repoManager.fileState.selectedFile;

      const fileTree = await renderTree(r);
      // If we have a selected file we want to ensure it matches whats actually in the file if we do
      // a git pull, git stash, or git pop
      if (selectedFile) {
        const fileContent = await gitFs.getFileContent(
          r,
          selectedFile,
          'preview',
        );
        const current = getState().repoManager;
        if (
          !isOpenProject(current, r) ||
          current.repoAccessObject !== state.repoManager.repoAccessObject ||
          current.fileState.selectedFile !== selectedFile ||
          unsavedFile()
        )
          return fileTree;
        if (fileContent) {
          dispatch(setFileContent(fileContent));
        } else {
          dispatch(setFileContent({ content: '', type: '' }));
          dispatch(setSelectedFile(null));
        }
      }

      return fileTree;
    } catch (error) {
      console.error(error);
      return rejectWithValue(error);
    }
  },
);

const renderTree = async (r: RepoAccessObject) => {
  const repoPath = getRepoPath(r);
  const gitFs = getFsInstance();

  // This type keeps the public package name in emitted Redux declarations.
  const treeData: FolderStruct[] = await gitFs.getFolderStructure(repoPath, '');

  const dirRoot = {
    id: '/', // Use repo name as the ID
    name: '', // Display the repo name
    children: treeData, // Attach transformed tree data
    isBranch: true,
  };

  return flattenTree(dirRoot);
};

export const {
  setCurrentBranch,
  setAllBranches,
  addRepo,
  removeRepo,
  countEndedAction,
  setCurrentRepo,
  setSelectedFile,
  setClipBoard,
  setFileContent,
  setCurrentWorkingDir,
  setLastSelectedPath,
  pushCourseList,
  selectCourse,
  setCourseList,
  unselectCourse,
  renameCurrentCourse,
  setCurrentFileSystemType,
  setLoadingState,
} = repoManagerSlice.actions;

export default repoManagerSlice.reducer;
export const currentFsTypeSel = (state: RootState) =>
  state.repoManager.fileSystemType;

export const currentRepoAccessObjectSel = (state: RootState) =>
  state.repoManager.repoAccessObject;

export const selectedCoursePathSel = (state: RootState) =>
  state.repoManager.fileState.selectedCourse?.basePath;
