import { NodeRef, useRealm } from '@mdxeditor/gurx';
import { useEffect, useMemo } from 'react';
import { AssetType, useLessonAssets } from './LessonAssetsContext';
import { debugLogError, useToaster } from '@rapid-cmi5/ui';
import { AuthorError } from '../../services/course/authorError';
import { runUpload } from '../../services/course/exclusiveSave';
import { runStorageWork } from '../../services/storage/writerLock';

export type AssetUploadHandler = (file: File) => Promise<string>;

const uploadError = (name: string, error?: unknown) => ({
  message: `Failed to upload ${name}. ${error instanceof AuthorError ? error.message : 'Please try again.'}`,
  severity: 'error' as const,
});

// Custom plugin handlers can reject without going through the lesson upload hook.
export function useMediaUploadError(error$: NodeRef<string>) {
  const realm = useRealm();
  const displayToaster = useToaster();
  useEffect(
    () => realm.sub(error$, (name) => displayToaster(uploadError(name))),
    [realm, error$, displayToaster],
  );
}

const readFileAsBytes = (file: File): Promise<Uint8Array<ArrayBuffer>> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (!reader.result) {
        reject(new Error('FileReader returned no result'));
        return;
      }

      resolve(new Uint8Array(reader.result as ArrayBuffer));
    };

    reader.onabort = reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });

/**
 * Returns upload handlers keyed by asset type. Each handler writes the
 * selected file into the lesson asset filesystem and returns the saved
 * asset path.
 */
export const useAssetUploadHandlers = (): Record<
  AssetType,
  AssetUploadHandler
> => {
  const displayToaster = useToaster();
  const { uploadAsset } = useLessonAssets();

  return useMemo(() => {
    const make =
      (type: AssetType): AssetUploadHandler =>
      async (file) => {
        try {
          // A handover must not come between reading the file and storing it.
          const path = await runStorageWork(() =>
            runUpload(async () =>
              uploadAsset(type, file.name, await readFileAsBytes(file)),
            ),
          );
          if (!path) throw new Error('No saved path');
          return path;
        } catch (error) {
          debugLogError(`[useAssetUploadHandlers] Error saving file: ${error}`);
          displayToaster(uploadError(file.name, error));
          return '';
        }
      };

    return {
      image: make('image'),
      video: make('video'),
      audio: make('audio'),
      file: make('file'),
    };
  }, [uploadAsset, displayToaster]);
};
