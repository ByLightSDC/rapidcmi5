// hooks/usePublishActions.ts
import { useCallback } from 'react';
import axios from 'axios';
import { useSelector } from 'react-redux';
import { config, useRangeApi } from '@rapid-cmi5/ui';
import { debugLog } from '@rapid-cmi5/ui';
import {
  DownloadCmi5Outcome,
  DownloadCmi5Type,
} from '../../CourseBuilderApiTypes';
import {
  RepoAccessObject,
  RepoState,
} from '../../../../redux/repoManagerReducer';
import { RootState } from '../../../../redux/store';
import { getRepoAccess } from './GitContext';
import { getRepoPath, GitFS } from '../utils/fileSystem';
import { join } from 'path-browserify';
import {
  CourseAU,
  generateBlockId,
  generateCourseJson,
} from '@rapid-cmi5/cmi5-build-common';

export interface PcteProject {
  name: string;
}

export const usePublishActions = (
  fsInstance: GitFS,
  repoAccessObject: RepoAccessObject | null,
  token?: string,
  downloadCmi5Zip?: () => Promise<Pick<Response, 'blob'>>,
) => {
  const { currentBranch, fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );
  const currentCourse = fileState.selectedCourse;
  const { isRangeEnabled, processAu } = useRangeApi();

  const handleDownloadCmi5Zip = async (
    req: DownloadCmi5Type,
  ): Promise<DownloadCmi5Outcome> => {
    const r = getRepoAccess(repoAccessObject);
    if (!currentBranch || !currentCourse) {
      throw Error(
        `Current branch : ${currentBranch} or current course : ${currentCourse} have not been set`,
      );
    }

    try {
      const repoPath = getRepoPath(r);

      const folderStructure = await fsInstance.getFolderStructure(
        join(repoPath, currentCourse.basePath),
        currentCourse.basePath,
        true,
      );

      if (!folderStructure) throw new Error('Course folder was empty');

      const courseData = generateCourseJson(folderStructure);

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
      } else {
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
        if (!courseData) {
          throw new Error('Course data was null');
        }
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
      throw Error(String(err));
    }

    return 'completed';
  };

  const resolvePCTEProjects = useCallback(async (): Promise<PcteProject[]> => {
    try {
      const response = await axios.get<PcteProject[]>(
        `${config.DEVOPS_API_URL}/v1/cmi5/courses`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      return response.data ?? [];
    } catch (e) {
      console.error('Could not retrieve available projects from PCTE', e);
      return [];
    }
  }, [token]);

  const generatePCTEZip = async (repo: string) => {
    const r = getRepoAccess(repoAccessObject);

    if (!repo) {
      console.error('No repo selected');
      return null;
    }

    const zip = await fsInstance.generateRepoZip(r);
    if (Object.keys(zip.files).length === 0) {
      console.error('Generated ZIP is empty');
      return null;
    }

    return zip;
  };

  const publishToPCTE = async (repoSrc: string, repoDest: string) => {
    const zip = await generatePCTEZip(repoSrc);
    if (!zip) return;

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    if (zipBlob.size === 0) {
      console.error('Generated ZIP blob is empty');
      return;
    }

    const formData = new FormData();
    formData.append(
      'file',
      new File([zipBlob], `${repoSrc}.zip`, { type: 'application/zip' }),
    );
    formData.append('project', repoDest);

    try {
      await axios.post(`${config.DEVOPS_API_URL}/v1/cmi5/courses`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
          Authorization: `Bearer ${token}`,
        },
      });
    } catch (error) {
      console.error('Upload failed:', error);
    }
  };

  return {
    resolvePCTEProjects,
    publishToPCTE,
    handleDownloadCmi5Zip,
  };
};
