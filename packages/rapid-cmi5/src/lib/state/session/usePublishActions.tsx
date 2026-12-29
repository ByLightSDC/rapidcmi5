// hooks/usePublishActions.ts
import { useSelector } from 'react-redux';
import { useRangeApi } from '@rapid-cmi5/ui';
import { debugLog } from '@rapid-cmi5/ui';
import {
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

export const usePublishActions = (
  fsInstance: GitFS,
  repoAccessObject: RepoAccessObject | null,
  downloadCmi5Zip?: () => Promise<Pick<Response, 'blob'>>,
) => {
  const { currentBranch, fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );
  const currentCourse = fileState.selectedCourse;
  const { isRangeEnabled, processAu } = useRangeApi();

  const handleDownloadCmi5Zip = async (
    req: DownloadCmi5Type,
    reportMissingSlide?: (message: string) => void,
  ): Promise<DownloadCmi5Outcome> => {
    const r = getRepoAccess(repoAccessObject);
    if (!currentBranch || !currentCourse) {
      throw Error(
        `Current branch : ${currentBranch} or current course : ${currentCourse} have not been set`,
      );
    }

    let outcome: DownloadCmi5Outcome = 'started';
    try {
      let courseData: CourseData;
      if (fsInstance.isElectron) {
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
        outcome = { filePath: buildResult.filePath };
        courseData = buildResult.courseData;
        for (const warning of buildResult.warnings)
          reportMissingSlide?.(warning);
      } else {
        const course = await fsInstance.readCourseForPackage(
          r,
          currentCourse.basePath,
          reportMissingSlide,
        );
        courseData = course.courseData;
        if (!downloadCmi5Zip) throw Error('Download cmi5 zip is not defined');
        await fsInstance.withBuildFolder(async (buildFolder) => {
          await fsInstance.downloadCmi5PlayerIfNeeded(
            downloadCmi5Zip,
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
        const failedAus: Array<{
          au: CourseAU;
          blockId: string;
          error: unknown;
        }> = [];
        for (const block of courseData.blocks) {
          const blockId = generateBlockId({
            courseId: courseData.courseId,
            blockName: block.blockName,
          });

          for (const au of block.aus) {
            try {
              await processAu(au, blockId);
            } catch (err) {
              failedAus.push({ au, blockId, error: err });
            }
          }
        }
        // Attempt to create all au mappings and show the errors after
        if (failedAus.length > 0) {
          const auDetails = failedAus
            .map(
              (f) =>
                `"${f.au.auName}" (scenario: ${f.au.rangeosScenarioName ?? 'unknown'}, uuid: ${f.au.rangeosScenarioUUID ?? 'unknown'}): ${f.error}`,
            )
            .join('\n');
          throw new Error(
            `Failed to create mapping for the following AUs:\n${auDetails}`,
          );
        }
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
    }

    return outcome;
  };

  /** Reads the saved course as an export does. */
  const readSavedCourse = async (): Promise<CourseData | undefined> => {
    if (!currentCourse) return undefined;
    const { courseData } = await fsInstance.readCourseWithoutMedia(
      getRepoAccess(repoAccessObject),
      currentCourse.basePath,
    );
    return courseData;
  };

  return {
    readSavedCourse,
    handleDownloadCmi5Zip,
  };
};
