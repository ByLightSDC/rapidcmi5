import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import { ScenarioActivityForm } from '../../../../features/scenarios/components/forms/ScenarioActivityForm';
import { MoveOnCriteriaEnum } from '@rapid-cmi5/cmi5-build-common';
import { FormCrudType, lightTheme, defaultCourseData } from '@rapid-cmi5/ui';
import { Provider } from 'react-redux';
import courseBuilder, {
  openCourse,
} from '../../../../state/store/courseBuilderReducer';
import { SaveSlideButton } from './SaveSlideButton';

jest.mock('../../../../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({ isGitLoaded: true }),
}));
jest.mock('../../../../state/course/RC5Context', () => ({
  RC5Context: jest.requireActual('react').createContext({}),
}));
const mockPromptSave = jest.fn();
jest.mock('../../../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({ promptSaveCourseFile: mockPromptSave }),
}));

const source = { repoPath: '/inBrowser/repo', basePath: 'field' };

it.each([
  ['can save an open course without an id', undefined, source, false],
  ['can save an open course with an id of no value', null, source, false],
  ['has nothing to save in a course with an empty id', '', source, true],
  ['has nothing to save in a course with an id', 'course', source, true],
  ['has nothing to save when no course is open', '', null, true],
])('%s before any change', (_name, courseId, openSource, disabled) => {
  const store = configureStore({ reducer: { courseBuilder } });
  store.dispatch(
    openCourse({
      // A course file can have no id, which the type does not tell.
      courseData: { ...defaultCourseData, courseId: courseId as string },
      source: openSource,
    }),
  );

  render(
    <Provider store={store}>
      <SaveSlideButton />
    </Provider>,
  );

  const button = screen.getByRole('button', { name: 'Save Files' });
  expect(button).toHaveProperty('disabled', disabled);
});

it('checks an unchanged activity on Ctrl+S without starting a save', async () => {
  const store = configureStore({ reducer: { courseBuilder } });
  store.dispatch(
    openCourse({
      courseData: { ...defaultCourseData, courseId: 'course' },
      source,
    }),
  );
  await act(async () => {
    render(
      <ThemeProvider theme={lightTheme}>
        <NotificationsProvider>
          <Provider store={store}>
            <SaveSlideButton />
          </Provider>
          <ScenarioActivityForm
            crudType={FormCrudType.edit}
            defaultFormData={{
              uuid: '',
              name: '',
              promptClass: true,
              moveOnCriteria: MoveOnCriteriaEnum.Completed,
            }}
            directiveName="scenario"
            onSave={jest.fn()}
          />
        </NotificationsProvider>
      </ThemeProvider>,
    );
  });
  const button = screen.getByRole('button', { name: 'Save Files' });
  expect(button).toHaveProperty('disabled', true);
  expect(screen.queryByText('Enter a class ID')).toBeNull();
  await act(async () => {
    fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
  });
  expect(await screen.findByText('Enter a class ID')).toBeTruthy();
  expect(mockPromptSave).not.toHaveBeenCalled();
});
