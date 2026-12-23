import {
  getGraphQLSubscriptionsUrl,
  getGraphQLUrl,
  setRangeGraphQLConfig,
} from './config';

describe('range GraphQL addresses', () => {
  afterEach(() => {
    setRangeGraphQLConfig({});
  });

  it('falls back to localhost until the app gives its configuration', () => {
    expect(getGraphQLUrl()).toBe('http://localhost');
    expect(getGraphQLSubscriptionsUrl()).toBe('http://localhost');
  });

  it('follows an address that the app changes after start', () => {
    const appConfig: {
      DEVOPS_GQL_URL?: string;
      DEVOPS_GQL_SUBSCRIPTIONS_URL?: string;
    } = {};
    setRangeGraphQLConfig(appConfig);
    expect(getGraphQLUrl()).toBe('http://localhost');

    appConfig.DEVOPS_GQL_URL = 'https://range.example/graphql';
    appConfig.DEVOPS_GQL_SUBSCRIPTIONS_URL = 'wss://range.example/graphql';

    expect(getGraphQLUrl()).toBe('https://range.example/graphql');
    expect(getGraphQLSubscriptionsUrl()).toBe('wss://range.example/graphql');
  });
});
