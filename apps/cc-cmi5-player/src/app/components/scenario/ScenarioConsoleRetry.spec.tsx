import { act, fireEvent, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { QueryClient, QueryClientProvider } from 'react-query';
import { request } from 'graphql-request';
import auReducer from '../../redux/auReducer';
import ScenarioConsoleTab from './ScenarioConsoleTab';

jest.mock('graphql-request', () => ({
  request: jest.fn(),
  gql: String.raw,
}));
jest.mock('@rapid-cmi5/range-data-access', () =>
  jest.requireActual(
    '../../../../../../libs/range/data-access/src/lib/api/useRangeResourceConsolesGraph',
  ),
);
jest.mock('../../../../../../packages/ui/src/lib/utility/useToaster', () => ({
  useToaster: () => jest.fn(),
}));
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../../packages/ui/src/lib/utility';
  return {
    config: { CMI5_SSO_ENABLED: true },
    ButtonMainUi: jest.requireActual(lib + '/buttons').ButtonMainUi,
    useQueryDetails: jest.requireActual(lib + '/useQueryDetails')
      .useQueryDetails,
    LoadingUi: () => <span>Loading...</span>,
  };
});
jest.mock('./console/ConsolePopup', () => () => <span>Console open</span>);

it.each(['missing', 'failed'])(
  'opens a console after a %s lookup and a retry',
  async (mode) => {
    const client = new QueryClient();
    const store = configureStore({ reducer: { au: auReducer } });
    const query = jest.mocked(request).mockReset();
    if (mode === 'missing') query.mockResolvedValueOnce({ rangeConsoles: [] });
    else query.mockRejectedValueOnce(new Error('Unavailable'));
    let finish: () => void = () => {
      throw Error('No retry was started');
    };
    query.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              rangeConsoles: [
                { details: { connectionId: 'one' }, parameters: {} },
              ],
            });
        }),
    );
    window.history.replaceState(
      {},
      '',
      '/?console=one&rangeId=range&scenarioId=lab',
    );
    try {
      render(
        <Provider store={store}>
          <QueryClientProvider client={client}>
            <ScenarioConsoleTab />
          </QueryClientProvider>
        </Provider>,
      );
      expect(await screen.findByRole('alert')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      expect(await screen.findByText('Loading...')).toBeTruthy();
      expect(screen.queryByRole('button')).toBeNull();
      await act(async () => {
        finish();
      });
      expect(await screen.findByText('Console open')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      client.clear();
      window.history.replaceState({}, '', '/');
    }
  },
);
