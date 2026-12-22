/* defaults to be used by hooks */

/**
 * The addresses of the range GraphQL server. The app may change them after start, so the hooks
 * read them from the app's own object each time they make a request.
 */
export interface RangeGraphQLConfig {
  DEVOPS_GQL_URL?: string;
  DEVOPS_GQL_SUBSCRIPTIONS_URL?: string;
}

let graphQLConfig: RangeGraphQLConfig = {};

/**
 * Gives the hooks the app's configuration object. The app calls this once before it renders.
 * @param appConfig The object that holds the current addresses
 */
export function setRangeGraphQLConfig(appConfig: RangeGraphQLConfig) {
  graphQLConfig = appConfig;
}

export const defaultSortOrderBy = 'dateEdited';
export const defaultSortOrder = 'desc'; // this will put the last edited at the top
// FOR PERM CACHING ADD : staleTime: Infinity,
export const defaultQueryConfig: any = {
  // DEFAULT CONFIG FOR CALLING ON MOUNT AND AVOIDING MULTI ERROR MESSAGES
  // READ MORE : https://react-query.tanstack.com/reference/useQuery
  retry: false,
  refetchInterval: false,
  refetchOnReconnect: false,
  refetchOnWindowFocus: false,
  refetchIntervalInBackground: false,
};

export const queryHooksConfig: any = {
  headers: { Authorization: `Bearer <put the token here>` },
};

export function getGraphQLUrl(): string {
  return graphQLConfig.DEVOPS_GQL_URL || 'http://localhost';
}

export function getGraphQLSubscriptionsUrl(): string {
  return graphQLConfig.DEVOPS_GQL_SUBSCRIPTIONS_URL || 'http://localhost';
}

export const infiniteRecordLimit = 9999;

/**
 * Returns the nested object for metadata filtering
 * - currently this is the "list" of tags from metadataTags filter
 * @param reqOptions
 * @returns {} jsonObject to match against metadata.rangeOsUI.tagValues or empty object
 */
export function getMetadataFilterParam(reqOptions: any) {
  const metadataParam: { [key: string]: any } = {};
  if (reqOptions?.metadataTags) {
    metadataParam['rangeOsUI'] = {};
    const tagValues: { [key: string]: number } = {};
    const tags = reqOptions.metadataTags.split(/,\s*/); // in case there's a space after comma
    tags.forEach((tag: string) => {
      tagValues[`${tag}`] = 0;
    });
    metadataParam['rangeOsUI']['tagValues'] = tagValues;
  }
  return metadataParam;
}
