import { act, render } from '@testing-library/react';
import { useGraphQLClient } from '@rangeos-nx/frontend/clients/hooks';
import AutoGraderSubscription from './AutoGraderSubscription';

jest.mock('@rangeos-nx/frontend/clients/hooks', () => ({
  useGraphQLClient: jest.fn(),
  graphqlAutoGraderResultsFields: 'result { success } autoGrader { uuid }',
}));
jest.mock('../../../debug', () => ({ logger: { warn: jest.fn() } }));

it('delivers each successful grader once and subscribes again when the scenario changes', () => {
  const unsubscribe = jest.fn();
  const subscribe = jest.fn().mockReturnValue(unsubscribe);
  (useGraphQLClient as jest.Mock).mockReturnValue({ subscribe });
  const onResult = jest.fn();
  const onGrader = jest.fn();
  const view = (scenarioId: string) => (
    <AutoGraderSubscription
      rangeId="range"
      scenarioId={scenarioId}
      onGrader={onGrader}
      onResult={onResult}
    />
  );
  const { rerender } = render(view('first'));
  const emit = (success: boolean) =>
    subscribe.mock.calls[0][1].next({
      data: {
        autoGraderResults: {
          autoGrader: { uuid: 'grader' },
          result: { success },
        },
      },
    });
  emit(false);
  expect(onGrader).toHaveBeenCalledWith({ uuid: 'grader' });
  emit(false);
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith({ uuid: 'grader' }, false, undefined);
  emit(true);
  emit(true);
  emit(false);
  expect(onResult).toHaveBeenCalledTimes(2);
  expect(onResult).toHaveBeenLastCalledWith(
    { uuid: 'grader' },
    true,
    undefined,
  );
  rerender(view('second'));
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(subscribe.mock.calls[1][0].variables).toEqual({
    rangeId: 'range',
    scenarioId: 'second',
  });
});

it('keeps a healthy subscription open, retries ended subscriptions, and stops on unmount', () => {
  jest.useFakeTimers();
  try {
    const clients = Array.from({ length: 3 }, () => {
      const unsubscribe = jest.fn();
      return { subscribe: jest.fn().mockReturnValue(unsubscribe), unsubscribe };
    });
    (useGraphQLClient as jest.Mock).mockImplementation(
      (_url, restartKey) => clients[restartKey],
    );
    const onResult = jest.fn();
    const { unmount } = render(
      <AutoGraderSubscription
        rangeId="range"
        scenarioId="scenario"
        onGrader={jest.fn()}
        onResult={onResult}
      />,
    );
    const result = {
      data: {
        autoGraderResults: {
          autoGrader: { uuid: 'grader' },
          result: { success: true },
        },
      },
    };
    clients[0].subscribe.mock.calls[0][1].next(result);
    for (const [index, client] of clients.entries()) {
      expect(client.subscribe).toHaveBeenCalledTimes(1);
      client.subscribe.mock.calls[0][1].next(result);
      act(() => {
        jest.advanceTimersByTime(40_000);
      });
      expect(client.unsubscribe).not.toHaveBeenCalled();
      if (index < clients.length - 1) {
        act(() => client.subscribe.mock.calls[0][1].complete());
        act(() => {
          jest.advanceTimersByTime(20_000);
        });
        expect(client.unsubscribe).toHaveBeenCalledTimes(1);
      }
    }
    expect(onResult).toHaveBeenCalledTimes(1);
    unmount();
    expect(clients[2].unsubscribe).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
