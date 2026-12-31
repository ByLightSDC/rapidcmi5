import { useState } from 'react';
import {
  CourseAU,
  getLessonFolder,
  ScenarioApi,
} from '@rapid-cmi5/cmi5-build-common';
import { debugLogError, useRangeApi } from '@rapid-cmi5/ui';
import {
  fetchLaunchUrl,
  rewriteLaunchHost,
  fetchFirstAuId,
} from './cmi5LaunchLinks';
import { randomUuid } from '../../../../../shared/randomUuid';
import {
  loadLessonViaIpc,
  writeConfigViaHttp,
  loadLessonViaZip,
} from './writeConfig';
import { AuthorError } from '../../../../../services/course/authorError';
import { getFsInstance } from '../../../../../services/storage/gitFsInstance';
import type {
  Course,
  RepoAccessObject,
} from '../../../../../state/store/repoManagerReducer';

export const DEFAULT_ACTOR_HOMEPAGE = 'https://moodle.com';
export const DEFAULT_RETURN_URL = 'https://lms.example.com/return';

function playerDidNotAnswer(error: unknown): never {
  if (error instanceof AuthorError) throw error;
  debugLogError(error instanceof Error ? error.message : String(error));
  throw new AuthorError(
    'The test player did not answer. Check its address under Advanced, or use Preview.',
  );
}

export interface LaunchInPlayerOptions {
  currentLesson: CourseAU | undefined;
  /** The block of the lesson, which names the folder of a lesson without one. */
  blockName: string;
  hasIpc: boolean;
  playerUrl: string;
  rebuildPlayerZip: boolean;
  repoAccessObject: RepoAccessObject | null;
  currentCourse: Course | null | undefined;
  downloadCmi5Player?: () => Promise<Pick<Response, 'blob'>>;
  useRealLaunchLink: boolean;
  lmsApiBase: string;
  lmsCourseId: string;
  lmsToken: string;
  resolvedActorName: string;
  actorHomePage: string;
  returnUrl: string;
  currentAuIndex: number;
  selectedScenario: ScenarioApi | null;
  onSuccess: () => void;
}

/**
 * Orchestrates publishing the current lesson to the cmi5 player and (optionally)
 * fetching a real LMS launch URL + mapping a scenario to the AU.
 */
export function useLaunchInPlayer() {
  const [isLoading, setIsLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { isRangeEnabled, createAuMapping } = useRangeApi();
  const reset = () => {
    setError(null);
    setStatusMsg(null);
  };

  const launch = async (opts: LaunchInPlayerOptions) => {
    const {
      currentLesson,
      blockName,
      hasIpc,
      playerUrl,
      rebuildPlayerZip,
      repoAccessObject,
      currentCourse,
      downloadCmi5Player,
      useRealLaunchLink,
      lmsApiBase,
      lmsCourseId,
      lmsToken,
      resolvedActorName,
      actorHomePage,
      returnUrl,
      currentAuIndex,
      selectedScenario,
      onSuccess,
    } = opts;

    if (!currentLesson) {
      setError('No lesson selected.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setStatusMsg(null);

    try {
      const fsInstance = getFsInstance();

      if (hasIpc) {
        if (!repoAccessObject || !currentCourse?.basePath) {
          throw new Error('Open a course of a project first.');
        }
        setStatusMsg('Loading the course into the player…');
        await loadLessonViaIpc(
          repoAccessObject.repoName,
          currentCourse.basePath,
          getLessonFolder(blockName, currentLesson),
          playerUrl,
        );
      } else if (repoAccessObject && currentCourse?.basePath) {
        const { folder } = await fsInstance.readCourseForPackage(
          repoAccessObject,
          currentCourse.basePath,
        );
        const zipBlob = await fsInstance.withBuildFolder(
          async (buildFolder) => {
            if (rebuildPlayerZip && downloadCmi5Player) {
              setStatusMsg('Loading the player…');
              await fsInstance
                .downloadCmi5PlayerIfNeeded(downloadCmi5Player, buildFolder)
                .catch(playerDidNotAnswer);
            } else {
              setStatusMsg('Connecting to the test player…');
              await fsInstance
                .seedPlayerCacheFromDevServer(playerUrl, buildFolder)
                .catch(playerDidNotAnswer);
            }

            setStatusMsg('Building course zip…');
            return fsInstance.buildCmi5CourseBlob(
              repoAccessObject,
              currentCourse.basePath,
              buildFolder,
            );
          },
        );
        const lessonDirPath = `compiled_course/blocks/${currentLesson.dirPath}`;
        const courseDirPath = `compiled_course/blocks/${folder}`;

        setStatusMsg('Uploading to player…');
        await loadLessonViaZip(
          playerUrl,
          zipBlob,
          lessonDirPath,
          courseDirPath,
        ).catch(playerDidNotAnswer);
      } else {
        const auJson = JSON.stringify(currentLesson, null, 2);
        await writeConfigViaHttp(playerUrl, auJson).catch(playerDidNotAnswer);
      }

      if (useRealLaunchLink) {
        if (!lmsToken.trim()) {
          setError('LMS bearer token is required for real launch link.');
          return;
        }
        if (!lmsCourseId.trim()) {
          setError('LMS course ID is required for real launch link.');
          return;
        }
        if (!resolvedActorName.trim()) {
          setError('Actor name is required for real launch link.');
          return;
        }

        setStatusMsg('Requesting launch URL from LMS…');
        const launchUrl = await fetchLaunchUrl({
          lmsApiBase,
          courseId: lmsCourseId.trim(),
          auIndex: currentAuIndex,
          token: lmsToken.trim(),
          actorName: resolvedActorName.trim(),
          actorHomePage: actorHomePage.trim() || DEFAULT_ACTOR_HOMEPAGE,
          registration: randomUuid(),
          returnUrl: returnUrl.trim() || DEFAULT_RETURN_URL,
        });
        const localUrl = rewriteLaunchHost(launchUrl, playerUrl);

        if (selectedScenario) {
          setStatusMsg('Mapping scenario to AU…');
          try {
            const auId = await fetchFirstAuId({
              lmsApiBase,
              courseId: lmsCourseId.trim(),
              token: lmsToken.trim(),
            });

            if (!isRangeEnabled)
              throw Error(
                'Range API was not enabled. Invalid attempt to create mapping.',
              );

            await createAuMapping(auId, selectedScenario.uuid);
          } catch (err: unknown) {
            debugLogError(err instanceof Error ? err.message : String(err));
          }
        }

        window.open(localUrl, '_blank');
        onSuccess();
        return;
      }

      window.open(playerUrl, '_blank');
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
      setStatusMsg(null);
    }
  };

  return { launch, isLoading, statusMsg, error, reset };
}
