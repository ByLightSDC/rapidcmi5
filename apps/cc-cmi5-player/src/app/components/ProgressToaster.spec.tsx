import { StrictMode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, screen } from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core/useNotifications';

import reducer, {
  queueProgressToast,
} from '../redux/progressNotificationReducer';
import { buildAutograderToast } from '../utils/ProgressNotifications';
import ProgressToaster from './ProgressToaster';

const mockDisplayToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({ useToaster: () => mockDisplayToast }));

it('routes a verified objective to its focused console and ignores failed grader notices', () => {
  const store = configureStore({ reducer: { progressNotification: reducer } });
  render(
    <StrictMode>
      <Provider store={store}>
        <NotificationsProvider>
          <div data-console-window="alpha">
            <div data-console-frame data-testid="frame" />
            <button>Console input</button>
          </div>
          <ProgressToaster />
        </NotificationsProvider>
      </Provider>
    </StrictMode>,
  );
  const title = screen.getByTestId('frame');
  const input = screen.getByText('Console input');
  input.focus();
  const emit = (name: string, scenario: string, success: boolean) =>
    act(() => {
      store.dispatch(
        queueProgressToast(buildAutograderToast({ name }, scenario, success)),
      );
    });

  emit('Reconnect DNS', 'beta', false);
  expect(title.childElementCount).toBe(0);
  expect(mockDisplayToast).not.toHaveBeenCalled();

  emit('Verify backup', 'alpha', true);
  const firstBlink = title.querySelector('.console-event-blink');
  expect(firstBlink?.getAttribute('data-result')).toBe('passed');
  expect(screen.getByText(/Autograder passed/).textContent).toContain(
    'Verify backup',
  );
  expect(title.textContent).toBe('');
  expect(document.activeElement).toBe(input);

  emit('Check permissions', 'alpha', false);
  expect(title.querySelector('.console-event-blink')).toBe(firstBlink);
  expect(title.childElementCount).toBe(1);
  expect(title.textContent).toBe('');
  expect(
    title.querySelector('.console-event-blink')?.getAttribute('data-result'),
  ).toBe('passed');
  expect(mockDisplayToast).not.toHaveBeenCalled();
});

it('shows a pass in the topmost matching live console while focus is elsewhere', () => {
  const store = configureStore({ reducer: { progressNotification: reducer } });
  render(
    <Provider store={store}>
      <NotificationsProvider>
        {[10, 30, 20].map((zIndex) => (
          <div key={zIndex} data-console-window="fixture" style={{ zIndex }}>
            <div data-console-frame data-testid={'host-' + zIndex} />
          </div>
        ))}
        <button>Emit pass</button>
        <ProgressToaster />
      </NotificationsProvider>
    </Provider>,
  );
  const host = screen.getByTestId('host-30');
  const button = screen.getByRole('button', { name: 'Emit pass' });
  button.focus();
  act(() => {
    store.dispatch(
      queueProgressToast(
        buildAutograderToast({ name: 'Verify DNS' }, 'fixture', true),
      ),
    );
  });
  expect(host.querySelector('.console-event-blink')).not.toBeNull();
  expect(host.textContent).toBe('');
  expect(document.activeElement).toBe(button);
});
