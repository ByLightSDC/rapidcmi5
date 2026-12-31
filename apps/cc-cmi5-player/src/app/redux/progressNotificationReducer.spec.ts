import reducer, {
  dismissResult,
  initialState,
  queueProgressToast,
  removeProgressToast,
} from './progressNotificationReducer';

describe('progressNotificationReducer', () => {
  it('preserves queued toasts in dispatch order', () => {
    const first = { message: 'First result', activityKey: 'first' };
    const second = { message: 'Second result', activityKey: 'second' };

    const withFirst = reducer(initialState, queueProgressToast(first));
    const withBoth = reducer(withFirst, queueProgressToast(second));

    expect(withBoth.toastQueue).toEqual([
      { id: 1, toast: first },
      { id: 2, toast: second },
    ]);
  });

  it('drops only the queued grade of the activity being retried', () => {
    const first = { message: 'First result', activityKey: 'first' };
    const second = { message: 'Second result', activityKey: 'second' };
    const pending = reducer(
      reducer(initialState, queueProgressToast(first)),
      queueProgressToast(second),
    );
    expect(reducer(pending, dismissResult('second')).toastQueue).toEqual([
      { id: 1, toast: first },
    ]);
  });

  it('removes only the toast at the front of the queue', () => {
    const withFirst = reducer(
      initialState,
      queueProgressToast({ message: 'First result', activityKey: 'first' }),
    );
    const withBoth = reducer(
      withFirst,
      queueProgressToast({ message: 'Second result', activityKey: 'second' }),
    );

    expect(reducer(withBoth, removeProgressToast(2)).toastQueue).toHaveLength(
      2,
    );
    expect(reducer(withBoth, removeProgressToast(1)).toastQueue).toEqual([
      { id: 2, toast: { message: 'Second result', activityKey: 'second' } },
    ]);
  });
});
