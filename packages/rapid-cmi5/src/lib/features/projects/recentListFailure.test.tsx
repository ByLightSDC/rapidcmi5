import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { GitContextProvider } from '../../state/session/GitContext';
import { store } from '../../state/store/store';
import { StartScreen } from './StartScreen';

jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

it('tells the author on desktop that the recent projects could not be read, and reads them again', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const getRecentProjects = jest.fn().mockResolvedValue([
    {
      id: 'Networks',
      name: 'Networks',
      isValid: true,
      lastAccessed: '2026-01-01T00:00:00.000Z',
    },
  ]);
  getRecentProjects.mockRejectedValueOnce(new Error('EACCES'));
  Reflect.set(window, 'fsApi', {
    closeProject: async () => undefined,
    getRecentProjects,
  });
  createNewFsInstance(true);
  render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <GitContextProvider>
          <StartScreen />
        </GitContextProvider>
      </ProductThemeProvider>
    </Provider>,
  );

  expect(
    await screen.findByText(
      /^Couldn't read your recent projects\. Your projects are not affected\./,
      { ignore: '[role="status"]' },
    ),
  ).toBeTruthy();
  // The tutorial belongs to the storage of a browser.
  expect(screen.queryByText('RapidCMI5 tutorial')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByRole('button', { name: 'Open Networks' }),
  ).toBeTruthy();
});
