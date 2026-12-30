/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  ApiProviders,
  commonAppReducer,
  defaultQuizContent,
  FormCrudType,
  lightTheme,
  setExpanded,
} from '@rapid-cmi5/ui';
import { act, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { QuizForm } from '../../quiz/components/QuizForm';

// The KSAT list is behind this flag, which is off in the released editor.
jest.mock('../../../featureFlags', () => ({
  featureFlagShouldShowKSATs: true,
}));

const ksat = (element_identifier: string) => ({
  element_identifier,
  element_type: 'knowledge' as const,
  title: 'Title',
  text: 'Text',
  doc_identifier: 'doc',
});

const openQuizWithKsats = async (ksats: ReturnType<typeof ksat>[]) => {
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
  // The KSAT list starts collapsed, so it is expanded for the tests.
  store.dispatch(setExpanded({ key: 'ksats', value: true }));
  await act(async () => {
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <MemoryRouter>
            <ApiProviders>
              <QuizForm
                activityType={RC5ActivityTypeEnum.quiz}
                crudType={FormCrudType.edit}
                defaultFormData={{ ...defaultQuizContent, ksats }}
                onSave={jest.fn()}
              />
            </ApiProviders>
          </MemoryRouter>
        </ThemeProvider>
      </Provider>,
    );
  });
};

describe('KSATsFieldGroup', () => {
  it('asks for the element of an entry that has none', async () => {
    await openQuizWithKsats([ksat('')]);

    expect(screen.getByText('Field is required')).toBeTruthy();
  });

  it('accepts an entry with an element', async () => {
    await openQuizWithKsats([ksat('K0001')]);

    expect(screen.getByDisplayValue('K0001')).toBeTruthy();
    expect(screen.queryByText('Field is required')).toBeNull();
  });
});
