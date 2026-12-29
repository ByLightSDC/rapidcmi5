/*
  This context is to be used for upload and listing assets in the current lesson while in rapid cmi5.
  The purpose of the context is to upload and retrieve assets based on your current AU while in design mode.
*/

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from 'react';

import { useSelector } from 'react-redux';
import { getRepoPath, statIfExists } from '../../services/storage/fileSystem';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import { AuthorError } from '../../services/course/authorError';
import { staysInCourse } from '../../services/course/coursePaths';
import { runUpload } from '../../services/course/exclusiveSave';
import {
  ignoredUploadMessage,
  lessonOutsideCourseMessage,
} from '../../services/course/messages';
import { runProjectWork } from '../../services/storage/projectWork';
import { join } from 'path-browserify';
import { debugLogError, useToaster } from '@rapid-cmi5/ui';
import {
  currentRepoAccessObjectSel,
  selectedCoursePathSel,
} from '../store/repoManagerReducer';
import { currentAuPath, currentSlideNum } from '../store/courseBuilderReducer';
import { GitContext } from '../session/GitContext';

export type AssetType = 'image' | 'video' | 'audio' | 'file';

export async function findAvailableAssetName(
  fileName: string,
  exists: (name: string) => Promise<boolean>,
): Promise<string> {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? fileName.slice(dot) : '';
  let candidate = fileName;
  let suffix = 1;
  while (await exists(candidate)) {
    candidate = `${base}-${suffix++}${extension}`;
  }
  return candidate;
}

export const ASSET_DIRS: Record<AssetType, string> = {
  image: 'Assets/Images',
  video: 'Assets/Videos',
  audio: 'Assets/Audio',
  file: 'Assets/Downloads',
};
interface CurrentLessonAssetsContext {
  getAsset: (type: AssetType, fileName: string) => Promise<string | undefined>;
  uploadAsset: (
    type: AssetType,
    fileName: string,
    data: Uint8Array<ArrayBuffer>,
  ) => Promise<string>;
  getAllAssets: (type: AssetType) => Promise<string[]>;
  getLocalFileBlob: (
    filePath: string,
    fileType?: string,
  ) => Promise<Blob | MediaSource | null>;
  getLocalFileBlobUrl: (
    filePath: string,
    fileType?: string,
  ) => Promise<string | null>;
}

const defaultFsAssetsContext: CurrentLessonAssetsContext = {
  getAsset: async () => undefined,
  uploadAsset: async () => '',
  getAllAssets: async () => [],
  getLocalFileBlob: async () => null,
  getLocalFileBlobUrl: async () => null,
};

export const CurrentLessonAssetsContext =
  createContext<CurrentLessonAssetsContext>(defaultFsAssetsContext);

interface tProviderProps {
  children?: React.ReactNode;
}

export const CurrentLessonAssetsContextProvider = (props: tProviderProps) => {
  const { children } = props;

  const currentAuPathSel = useSelector(currentAuPath);
  const currentRepoAccessObject = useSelector(currentRepoAccessObjectSel);
  const coursePath = useSelector(selectedCoursePathSel);
  const slideNumber = useSelector(currentSlideNum);

  const gitFs = getFsInstance();
  const displayToaster = useToaster();
  const { handleStageFile, readFileStatus } = useContext(GitContext);

  const imageCache = useRef<Map<string, string>>(new Map());
  const pendingUpload = useRef(Promise.resolve());

  /**
   * Asserts that the current AU path and repo are available, and returns them
   * as a single object. Use at the top of every asset operation so callers
   * never have to null-check the context selectors themselves.
   *
   * @throws If there is no current AU path or no current repo access object.
   */
  const getRequiredContext = useCallback(() => {
    if (!currentAuPathSel) throw new Error('No au path');
    if (!currentRepoAccessObject) throw new Error('No Repo Access Object');

    return {
      auPath: currentAuPathSel,
      repo: currentRepoAccessObject,
    };
  }, [currentAuPathSel, currentRepoAccessObject]);

  /**
   * Looks up an asset by type and file name within the current AU.
   *
   * @param type - Which asset bucket to search (image, video, audio, file).
   * @param fileName - The asset's file name (not a full path).
   * @returns The AU-relative path (e.g. `./Assets/Images/foo.png`) if the file
   * exists, otherwise `undefined`.
   */
  const getAsset = async (
    type: AssetType,
    fileName: string,
  ): Promise<string | undefined> => {
    const { auPath, repo } = getRequiredContext();

    const dir = ASSET_DIRS[type];
    const exists = await gitFs.fileExists(repo, join(auPath, dir, fileName));
    if (exists) return `./${dir}/${fileName}`;
    return undefined;
  };

  /**
   * Writes a new asset into the current AU's asset directory for the given
   * type, stages it for commit and lists it in the Git file status.
   *
   * @param type - Which asset bucket to write into.
   * @param fileName - File name to save the asset as.
   * @param data - Raw file bytes to write.
   * @returns The AU-relative path to the saved asset
   * (e.g. `./Assets/Images/foo.png`).
   * @throws If the file would not be in the folder of the selected course.
   */
  const uploadAsset = useCallback(
    async (
      type: AssetType,
      fileName: string,
      data: Uint8Array<ArrayBuffer>,
    ): Promise<string> => {
      const { auPath, repo } = getRequiredContext();
      if (coursePath === undefined) throw new Error('No selected course');

      const dir = ASSET_DIRS[type];
      const pathInCourse = (name: string) => {
        const path = join(auPath, dir, name);
        if (staysInCourse(coursePath, path)) return path;
        throw new AuthorError(lessonOutsideCourseMessage(auPath));
      };
      // Serialize uploads so files pasted together cannot claim the same name.
      const save = async () => {
        // Nothing outside the course is looked up either.
        pathInCourse(fileName);
        const directory = join(getRepoPath(repo), auPath, dir);
        const name = await findAvailableAssetName(
          fileName,
          async (candidate) => {
            const entry = await statIfExists(
              gitFs.fs,
              join(directory, candidate),
            );
            return entry !== null;
          },
        );
        const relativePath = pathInCourse(name);
        const readStatus = () =>
          readFileStatus(relativePath).catch((statusError: unknown) =>
            debugLogError(`No status of ${relativePath}: ${statusError}`),
          );
        const before = await readStatus();
        await gitFs.createFile(repo, relativePath, data);
        try {
          await handleStageFile(relativePath);
        } catch (error) {
          // The index can hold an earlier version of a file that is gone from
          // the disk. Only the author may take that out of it.
          const canClearIndex =
            before === 'unknown' || before === 'deleted_staged';
          const now = canClearIndex ? undefined : await readStatus();
          // The author is told that the upload failed and can repeat it, so
          // this copy must not stay behind and be committed. Staging a file
          // that is gone takes it out of the index and out of the list.
          const isStaged =
            now === 'added' || now === 'staged' || now === 'unmodified';
          if (!isStaged) await gitFs.deleteFile(repo, relativePath);
          if (isStaged || canClearIndex)
            await handleStageFile(relativePath).catch((stageError: unknown) =>
              debugLogError(`Could not stage ${relativePath}: ${stageError}`),
            );
          if (!isStaged) throw error;
        }
        // The upload is complete here, so a status that cannot be read is only
        // logged. The file is on disk, so an unknown status means ignored.
        if ((await readStatus()) === 'unknown')
          displayToaster({
            message: ignoredUploadMessage(name),
            severity: 'warning',
            autoHideDuration: 10000,
          });
        return `./${dir}/${name}`;
      };
      const upload = runProjectWork(repo, () =>
        runUpload(() => pendingUpload.current.then(save)),
      );
      pendingUpload.current = upload.then(
        () => undefined,
        () => undefined,
      );
      return upload;
    },
    [
      coursePath,
      displayToaster,
      getRequiredContext,
      gitFs,
      handleStageFile,
      readFileStatus,
    ],
  );

  /**
   * Lists every file name in the current AU's asset directory for the given
   * type. Subdirectories are excluded.
   *
   * @param type - Which asset bucket to list.
   * @returns An array of file names contained directly in that directory.
   */
  const getAllAssets = useCallback(
    async (type: AssetType): Promise<string[]> => {
      const { auPath, repo } = getRequiredContext();
      const path = join(auPath, ASSET_DIRS[type]);
      return await gitFs.listDirectoryFiles(repo, path);
    },
    [getRequiredContext, gitFs],
  );

  /**
   * Reads an asset out of the current AU as a Blob. Does not cache — every
   * call re-reads from the underlying filesystem.
   *
   * @param filePath - AU-relative path to the asset (e.g. `./Assets/Images/foo.png`).
   * @param fileType - MIME type to assign to the resulting Blob. Defaults to
   * `'image/png'`.
   * @returns The Blob, or `null` if the file could not be read.
   */
  const getLocalFileBlob = useCallback(
    async (
      filePath: string,
      fileType?: string,
    ): Promise<Blob | MediaSource | null> => {
      const { auPath, repo } = getRequiredContext();

      const pathto = join(auPath, filePath);
      return await gitFs.blobImageFile(repo, pathto, fileType || 'image/png');
    },
    [getRequiredContext, gitFs],
  );

  /**
   * Returns a cached object URL for an asset, creating one if needed. The
   * cache is keyed by `filePath` and wiped whenever the slide, AU, or repo
   * changes (URLs are revoked on cleanup).
   *
   * @param filePath - AU-relative path to the asset.
   * @param fileType - MIME type to assign when first creating the Blob.
   * Defaults to `'image/png'`.
   * @returns A blob URL safe to assign to `src`, or `null` if the file could
   * not be read.
   */
  const getLocalFileBlobUrl = useCallback(
    async (filePath: string, fileType?: string): Promise<string | null> => {
      const cache = imageCache.current;
      const key = `${slideNumber}:${filePath}`;
      const cached = cache.get(key);
      if (cached) return cached;

      const theBlob = await getLocalFileBlob(filePath, fileType);
      if (theBlob === null || cache !== imageCache.current) return null;
      const existing = cache.get(key);
      if (existing) return existing;

      const blobUrl = URL.createObjectURL(theBlob as Blob);
      cache.set(key, blobUrl);
      return blobUrl;
    },
    [getLocalFileBlob, slideNumber],
  );

  useEffect(() => {
    const cache = imageCache.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      imageCache.current = new Map();
    };
  }, [getLocalFileBlobUrl]);

  return (
    <CurrentLessonAssetsContext.Provider
      value={{
        getAsset,
        uploadAsset,
        getAllAssets,
        getLocalFileBlob,
        getLocalFileBlobUrl,
      }}
    >
      {children}
    </CurrentLessonAssetsContext.Provider>
  );
};

export const useLessonAssets = () => useContext(CurrentLessonAssetsContext);
