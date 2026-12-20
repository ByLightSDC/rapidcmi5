/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQuery } from 'react-query';
import { defaultQueryConfig, queryHooksConfig } from './config';
import { getErrorMessage } from './errorMessages';
import { DevopsApiClient } from '@rangeos-nx/frontend/clients/devops-api';

export const queryKeyRangeResourceScenarios = 'range-resource-scenarios';

export const useGetRangeResourceScenario = ({
  id,
  rangeId,
}: {
  id: string;
  rangeId: string;
}) => {
  const getResult = async () => {
    try {
      const response = await DevopsApiClient.scenariosRetrieveByRangeIdUuid(
        rangeId,
        id,
        undefined,
        queryHooksConfig,
      );
      return response.data;
    } catch (error: any) {
      throw getErrorMessage(error, 'An error occurred retrieving the Scenario');
    }
  };

  return useQuery([queryKeyRangeResourceScenarios, id], getResult, {
    ...defaultQueryConfig,
  });
};
