import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import progressNotification from '../redux/progressNotificationReducer';
import GraderHarness, { GraderHarnessContext } from './GraderHarness';

jest.mock('../debug', () => ({}));

it('previews ungraded completion and a scored pass without changing AU state', () => {
  const au = { auJson: { title: 'Network essentials' } };
  const store = configureStore({
    reducer: { au: () => au, progressNotification },
  });
  const controls = {
    graders: [{ uuid: 'dns', name: 'Verify DNS' }],
    emit: jest.fn(),
    reset: jest.fn(),
  };
  render(
    <Provider store={store}>
      <GraderHarnessContext.Provider value={controls}>
        <GraderHarness />
      </GraderHarnessContext.Provider>
    </Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Test Harness/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview complete' }));
  expect(store.getState().progressNotification.unitResult).toMatchObject({
    outcome: 'completed',
    auTitle: 'Network essentials',
    activities: [],
    gradePercent: undefined,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Preview pass' }));
  expect(store.getState().progressNotification.unitResult).toMatchObject({
    outcome: 'passed',
    gradePercent: 90,
    scoredActivityCount: 1,
  });
  expect(store.getState().au).toBe(au);
  expect(controls.emit).not.toHaveBeenCalled();
});
