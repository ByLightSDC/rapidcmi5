import { AxiosRequestConfig } from 'axios';
import qs from 'qs';
import { useQuery } from 'react-query';
import {
  AutoGrader,
  DevopsApiClient,
  loadAutoGraderPages,
} from '@rangeos-nx/frontend/clients/devops-api';
import {
  defaultQueryConfig,
  defaultSortOrderBy,
  defaultSortOrder,
  infiniteRecordLimit,
  getMetadataFilterParam,
  queryHooksConfig,
} from './config';
import { getErrorMessage } from './errorMessages';
import {
  AutoGraderEventData,
  AutoGraderEventResult,
} from './useAutoGraderResultsGraph';

export const queryKeyRangeResourceAutoGraders = 'range-resource-autograders';

/**
 * fix for BE breaking their API pattern
 */
export type DeployedAutoGrader = {
  uuid: string;
  autograder: AutoGrader | AutoGraderEventData;
  result?: AutoGraderEventResult;
};

export type AutoGraderMetadata = {
  rangeOsUI: {
    quizQuestion?: {
      questionId?: string;
      activityId?: string;
      questionType: AutoGraderQuestionTypeEnum;
      question?: string;
      answer?: string;
    };
  };
};

export enum AutoGraderQuestionTypeEnum {
  Individual = 'Individual CMI5',
  Collective = 'Collective',
}

export const useGetRangeResourceAutoGraders = (reqOptions?: any) => {
  const getResult = async (reqOptions?: any) => {
    try {
      const metadata = getMetadataFilterParam(reqOptions);
      const options: AxiosRequestConfig = {
        ...queryHooksConfig,
        params: { metadata },
        paramsSerializer(params) {
          return qs.stringify(params);
        },
        authToken: reqOptions?.authToken,
      };

      const fetchPage = (offset: number, limit: number) =>
        DevopsApiClient.deployedAutoGradersList(
          reqOptions?.rangeId,
          reqOptions?.scenarioId,
          reqOptions?.uuid,
          reqOptions?.name,
          reqOptions?.description,
          reqOptions?.author,
          undefined, //reqOptions?.metadata -- nested object must be set with paramsSerializer in options above
          reqOptions?.telemetryAgent,
          offset,
          limit,
          reqOptions?.search,
          reqOptions?.sortBy || defaultSortOrderBy,
          reqOptions?.sort || defaultSortOrder,
          options,
        );

      const data =
        reqOptions?.limit != null || reqOptions?.offset != null
          ? (
              await fetchPage(
                reqOptions.offset ?? 0,
                reqOptions.limit ?? infiniteRecordLimit,
              )
            ).data.data
          : await loadAutoGraderPages(fetchPage);
      if (!Array.isArray(data)) throw new Error('Missing autograder catalog');
      return data.map(
        (grader): DeployedAutoGrader => ({
          uuid: grader.uuid || '',
          autograder: grader,
        }),
      );
    } catch (error: any) {
      throw getErrorMessage(
        error,
        'An error occurred retrieving the Auto Graders',
      );
    }
  };

  return useQuery(
    [queryKeyRangeResourceAutoGraders, reqOptions],
    () => getResult(reqOptions),
    {
      ...defaultQueryConfig,
      keepPreviousData: false,
    },
  );
};
