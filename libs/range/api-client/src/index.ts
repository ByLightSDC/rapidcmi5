import {
  Cmi5AUMappingApiFactory,
  Cmi5ScenariosApiFactory,
  ManageInfrastructureResourcesRangesApiFactory,
  ManageRangeResourcesRangeAutoGradersApiFactory,
  ManageRangeResourcesScenariosApiFactory,
  RangeContentScenariosApiFactory,
} from './lib';

let DEVOPS_API_URL =
  process.env['NX_PUBLIC_DEVOPS_API_URL'] || 'http://localhost:8080';

const initializeDevOpsApiClient = (apiUrl?: string) => {
  if (apiUrl) {
    DEVOPS_API_URL = apiUrl;
  }

  const Cmi5AUMappingApi = Cmi5AUMappingApiFactory(undefined, DEVOPS_API_URL);
  const Cmi5ScenariosApi = Cmi5ScenariosApiFactory(undefined, DEVOPS_API_URL);
  const RangeResourceScenariosApi = ManageRangeResourcesScenariosApiFactory(
    undefined,
    DEVOPS_API_URL,
  );
  const RangeResourceAutoGradersApi =
    ManageRangeResourcesRangeAutoGradersApiFactory(undefined, DEVOPS_API_URL);
  const RangeApi = ManageInfrastructureResourcesRangesApiFactory(
    undefined,
    DEVOPS_API_URL,
  );
  const ScenariosApi = RangeContentScenariosApiFactory(
    undefined,
    DEVOPS_API_URL,
  );

  // A later group replaces a method of the same name in an earlier one.
  return {
    ...Cmi5AUMappingApi,
    ...Cmi5ScenariosApi,
    ...RangeResourceScenariosApi,
    ...RangeResourceAutoGradersApi,
    ...RangeApi,
    ...ScenariosApi,
  };
};
export let DevopsApiClient = initializeDevOpsApiClient();
export const overrideDevOpsApiClient = (apiUrl?: string) => {
  console.log('initializeDevOpsApiClient', apiUrl);
  DevopsApiClient = initializeDevOpsApiClient(apiUrl);
};

//Types & Interfaces
export type {
  AutoGrader,
  Cmi5AUMapping,
  Cmi5AuMappingUpdate,
  DeployedPackageDetail,
  DeployedRangeConsole,
  DeployedScenario,
  RangeContainer,
  RangeVM, //deployed vm
  ScenariosCreate1Request,
} from './lib';

//Enums
export {
  DeployedPackageDetailStatusEnum,
  DeployedRangeConsoleStatusEnum,
  DeployedScenarioDetailStatusEnum,
  MetaIconTypeEnum,
  RangeContainerStatusEnum,
  RangeVMKubevirtVmStatusEnum,
  RangeVMStatusEnum,
} from './lib';

export {
  InvalidAutoGraderPageError,
  loadAutoGraderPages,
} from './lib/loadAutoGraderPages';
