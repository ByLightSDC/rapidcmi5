import { act, fireEvent, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

import auReducer, {
  setIsRangeDataRetryPending,
  setRangeConsoleDataError,
  setRangeData,
  setRangeDataError,
  setScenarioAccessIssue,
} from '../../redux/auReducer';
import ScenarioConsoleTab from './ScenarioConsoleTab';

const mockConnectionId = 'connection-1';

jest.mock('@rapid-cmi5/range-data-access', () => ({
  useGetRangeResourceConsolesGraph: () => ({}),
}));

// The console query always finds the requested console, so it reports no error of its own.
jest.mock('@rapid-cmi5/ui', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    config: { CMI5_SSO_ENABLED: false },
    debugLog: jest.fn(),
    ButtonMainUi: jest.requireActual(
      '../../../../../../packages/ui/src/lib/utility/buttons',
    ).ButtonMainUi,
    LoadingUi: ({ message }: any) => <span>{message}</span>,
    useQueryDetails: ({ successFunction }: any) => {
      useEffect(() => {
        successFunction({
          rangeConsoles: [{ details: { connectionId: mockConnectionId } }],
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
    },
  };
});
jest.mock('./console/ConsolePopup', () => () => null);

describe('ScenarioConsoleTab', () => {
  beforeEach(() => {
    window.history.replaceState(
      {},
      '',
      `/?console=${mockConnectionId}&rangeId=range&scenarioId=scenario`,
    );
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it.each([
    ['scenario', setRangeDataError, 'rangeDataAttempts'],
    ['console', setRangeConsoleDataError, 'rangeConsoleDataAttempts'],
  ] as const)('retries only the failed %s request', (_, failed, counter) => {
    const store = configureStore({ reducer: { au: auReducer } });
    store.dispatch(failed('Request failed'));
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    const { rangeDataAttempts, rangeConsoleDataAttempts } = store.getState().au;
    expect({ rangeDataAttempts, rangeConsoleDataAttempts }).toEqual({
      rangeDataAttempts: 0,
      rangeConsoleDataAttempts: 0,
      [counter]: -1,
    });
  });

  it('does not start another lab while a retry is scheduled', () => {
    const store = configureStore({ reducer: { au: auReducer } });
    store.dispatch(setRangeDataError('Retrying...'));
    store.dispatch(setIsRangeDataRetryPending(true));
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByText('Loading...')).toBeTruthy();
  });

  it('shows loading while a scheduled scenario is polled', () => {
    const store = configureStore({ reducer: { au: auReducer } });
    store.dispatch(setRangeData({ scheduledScenarios: ['scheduled'] }));
    store.dispatch(setIsRangeDataRetryPending(true));
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    expect(screen.getByText('Loading...')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the credential error when the console query succeeds', () => {
    const store = configureStore({ reducer: { au: auReducer } });
    const message =
      'Error getting guacamole credentials. Maximum attempts reached.';
    store.dispatch(setRangeConsoleDataError(message));
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    expect(screen.getByRole('alert').textContent).toBe(message);
    expect(screen.queryByText('Loading...')).toBeNull();
    act(() => {
      store.dispatch(setRangeConsoleDataError(''));
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders scheduled data even when the deployed list is absent', () => {
    const store = configureStore({
      reducer: { au: auReducer },
      preloadedState: {
        au: {
          ...auReducer(undefined, { type: 'init' }),
          rangeData: { scheduledScenarios: ['scheduled'] } as any,
          rangeDataError: 'Scenario still scheduled. Maximum attempts reached.',
        },
      },
    });
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'Scenario still scheduled.',
    );
  });

  it('shows the shared access warning even when the console query succeeds', () => {
    const store = configureStore({ reducer: { au: auReducer } });
    store.dispatch(setScenarioAccessIssue({ kind: 'forbidden' }));
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    expect(screen.getByRole('alert').textContent).toContain(
      "You don't have access to this scenario",
    );
    act(() => {
      store.dispatch(setScenarioAccessIssue(undefined));
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a scenario error until the scenario request succeeds', () => {
    const store = configureStore({ reducer: { au: auReducer } });
    render(
      <Provider store={store}>
        <ScenarioConsoleTab />
      </Provider>,
    );
    expect(screen.queryByRole('alert')).toBeNull();

    act(() => {
      store.dispatch(setRangeDataError('Error initializing scenarios'));
    });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Error initializing scenarios');
    expect(alert.className).toContain('Error');

    act(() => {
      store.dispatch(setRangeDataError(''));
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
