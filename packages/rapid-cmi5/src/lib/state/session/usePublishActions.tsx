import { useCallback, useLayoutEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { useRangeApi } from '@rapid-cmi5/ui';
import { debugLog } from '@rapid-cmi5/ui';
import {
  ConfirmLabLinks,
  SavedExport,
  DownloadCmi5Outcome,
  DownloadCmi5Type,
} from '../dialogs/CourseBuilderApiTypes';
import { RepoAccessObject, RepoState } from '../store/repoManagerReducer';
import { RootState } from '../store/store';
import { getRepoAccess } from './GitContext';
import { errorMessage } from '../../services/git/gitErrors';
import { GitFS } from '../../services/storage/fileSystem';
import { join } from 'path-browserify';
import {
  CourseAU,
  CourseData,
  generateBlockId,
} from '@rapid-cmi5/cmi5-build-common';

interface PackageLinks {
  busy: boolean;
  source?: CourseData;
  saved: SavedExport;
  zipName: string;
  warnings: string[];
  linked: string[];
  pending: { au: CourseAU; blockId: string }[];
}

/** A course as it is saved, and whether its package needs the text editor. */
export type SavedCourse = { courseData: CourseData; includeEditor: boolean };

export const usePublishActions = (
  fsInstance: GitFS,
  repoAccessObject: RepoAccessObject | null,
  downloadCmi5Zip?: () => Promise<Pick<Response, 'blob'>>,
) => {
  const { currentBranch, fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );
  const currentCourse = fileState.selectedCourse;
  const { isRangeEnabled, processAu, session } = useRangeApi();
  const courseSource = useSelector(
    (state: RootState) => state.courseBuilder.courseSource,
  );
  const draft = useSelector(
    (state: RootState) => state.courseBuilder.courseData,
  );
  const fileChanges = useSelector(
    (state: RootState) => state.courseBuilder.fileChanges,
  );
  const retry = useRef<PackageLinks>();
  const player = useRef<Promise<Pick<Response, 'blob'>>>();
  const clearExport = useCallback(() => {
    retry.current = undefined;
    player.current = undefined;
  }, []);
  useLayoutEffect(
    () => clearExport,
    [
      clearExport,
      courseSource,
      draft,
      fileChanges,
      currentBranch,
      currentCourse?.basePath,
      repoAccessObject?.repoName,
      repoAccessObject?.fileSystemType,
      repoAccessObject?.folderKey,
      session,
      isRangeEnabled,
      fsInstance,
    ],
  );

  /** Loads the player once for the size and the export of one dialog. */
  const loadPlayer = (download: () => Promise<Pick<Response, 'blob'>>) => {
    const load = async () => {
      const response = await download();
      if ('ok' in response && !response.ok)
        throw new Error('Player unavailable');
      const blob = await response.blob();
      return { blob: async () => blob };
    };
    player.current ??= load().catch((error) => {
      player.current = undefined;
      throw error;
    });
    return player.current;
  };

  const handleDownloadCmi5Zip = async (
    req: DownloadCmi5Type,
    reportMissingSlide?: (message: string) => void,
    confirmLinks?: ConfirmLabLinks,
  ): Promise<DownloadCmi5Outcome> => {
    if (!currentCourse) throw new Error('Open a course before exporting.');
    const r = getRepoAccess(repoAccessObject);

    const previous = retry.current;
    if (previous?.busy) return 'canceled';
    const fresh = (): PackageLinks => ({
      busy: true,
      zipName: req.zipName,
      saved: 'started',
      warnings: [],
      pending: [],
      linked: [],
    });
    let links = previous?.zipName === req.zipName ? previous : fresh();
    links.busy = true;
    retry.current = links;
    try {
      let saved: CourseData | undefined;
      if (previous === links) {
        // Another program can edit the course while this form stays open.
        saved = (await readSavedCourse())?.courseData;
        if (
          retry.current === links &&
          JSON.stringify(saved) !== JSON.stringify(links.source)
        ) {
          links = fresh();
          retry.current = links;
        }
      }
      if (previous !== links) {
        let courseData: CourseData;
        if (fsInstance.isElectron) {
          // Only the builder follows symbolic links. Compare two editor reads
          // and let the builder report any export error.
          if (isRangeEnabled)
            links.source =
              saved ??
              (await readSavedCourse().catch(() => undefined))?.courseData;
          const buildResult = await window.ipc.cmi5Build(
            join(r.fileSystemType, r.repoName),
            currentCourse.basePath,
            req.zipName,
          );
          // RangeOS mappings are only created for a package that was saved.
          if (buildResult.canceled) return 'canceled';
          if (!buildResult.success) {
            throw new Error('The package could not be built');
          }
          links.saved = { filePath: buildResult.filePath };
          courseData = buildResult.courseData;
          links.warnings.push(...buildResult.warnings);
        } else {
          const course = await fsInstance.readCourseForPackage(
            r,
            currentCourse.basePath,
            (warning) => links.warnings.push(warning),
          );
          courseData = course.courseData;
          links.source = courseData;
          if (!downloadCmi5Zip) throw Error('Download cmi5 zip is not defined');
          await fsInstance.withBuildFolder(async (buildFolder) => {
            await fsInstance.downloadCmi5PlayerIfNeeded(
              () => loadPlayer(downloadCmi5Zip),
              buildFolder,
            );
            await fsInstance.buildCmi5Course(
              r,
              currentCourse.basePath,
              req.zipName,
              buildFolder,
            );
          });
        }

        if (isRangeEnabled) {
          for (const block of courseData.blocks) {
            const blockId = generateBlockId({
              courseId: courseData.courseId,
              blockName: block.blockName,
            });
            for (const au of block.aus) {
              if (au.rangeosScenarioName || au.rangeosScenarioUUID) {
                links.pending.push({ au, blockId });
              }
            }
          }
        }
      }
      for (const warning of links.warnings) reportMissingSlide?.(warning);
      if (links.pending.length && retry.current === links) {
        const approved = await confirmLinks?.(
          links.pending.map(({ au }) => au.auName),
          previous === links ? 'previous' : links.saved,
        );
        if (!approved) {
          links.pending = [];
          return previous === links ? 'skipped' : links.saved;
        }
      }
      const failures: string[] = [];
      const pending = links.pending;
      links.pending = [];
      for (const item of pending) {
        const { au, blockId } = item;
        if (retry.current !== links) {
          if (au.rangeosScenarioName || au.rangeosScenarioUUID)
            failures.push(au.auName);
          continue;
        }
        try {
          const confirmed = await processAu(au, blockId);
          if (confirmed) links.linked.push(au.auName);
          else if (au.rangeosScenarioName || au.rangeosScenarioUUID) {
            throw new Error('No lab link was confirmed.');
          }
        } catch (error) {
          links.pending.push(item);
          failures.push(au.auName + ' (' + errorMessage(error) + ')');
        }
      }
      if (failures.length) {
        throw new Error(
          [
            retry.current !== links
              ? 'The package was saved, but the lab links were not finished.'
              : 'The package was saved. Choose Export again to retry the missing links.',
            'Linked: ' + (links.linked.join(', ') || 'None'),
            'Not linked: ' + failures.join(', '),
          ].join('\n'),
        );
      }
    } catch (err) {
      debugLog('Failed downloading cmi5 zip', currentCourse.basePath);
      // The form shows this text, so the name of the desktop call is left out.
      throw new Error(
        errorMessage(err).replace(
          /^(?:Error invoking remote method '[^']*': )?(?:Error: )*/,
          '',
        ),
      );
    } finally {
      links.busy = false;
      if (retry.current === links && !links.pending.length)
        retry.current = undefined;
    }

    return previous === links ? 'linked' : links.saved;
  };

  /** Reads the saved course as an export does, and tells what its package needs. */
  const readSavedCourse = async (
    reportMissingSlide?: (message: string) => void,
  ): Promise<SavedCourse | undefined> => {
    if (!currentCourse) return undefined;
    return fsInstance.readCourseWithoutMedia(
      getRepoAccess(repoAccessObject),
      currentCourse.basePath,
      reportMissingSlide,
    );
  };

  /**
   * Tells how many bytes an export of the saved course has. The desktop app
   * packs its files, so only a finished package has a size there.
   */
  const measurePackage = async ({
    courseData,
    includeEditor,
  }: SavedCourse): Promise<number | undefined> => {
    if (!currentCourse || !downloadCmi5Zip || fsInstance.isElectron)
      return undefined;
    return fsInstance.measurePackage(
      getRepoAccess(repoAccessObject),
      currentCourse.basePath,
      () => loadPlayer(downloadCmi5Zip),
      {
        lessons: courseData.blocks.flatMap(({ aus }) => aus).length,
        includeEditor,
      },
    );
  };

  return {
    clearExport,
    readSavedCourse,
    measurePackage,
    handleDownloadCmi5Zip,
  };
};
