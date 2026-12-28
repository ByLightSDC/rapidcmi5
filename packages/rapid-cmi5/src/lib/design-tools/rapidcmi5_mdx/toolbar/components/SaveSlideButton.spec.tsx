import { configureStore } from '@reduxjs/toolkit';
import { render, screen } from '@testing-library/react';
import { defaultCourseData } from '@rapid-cmi5/ui';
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
jest.mock('../../../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({ promptSaveCourseFile: jest.fn() }),
}));

const source = { repoPath: '/inBrowser/repo', basePath: 'field' };

it.each([
  ['can save an open course without an id', undefined, source, false, ''],
  ['can save an open course with an id of no value', null, source, false, ''],
  ['has nothing to save in a course with an empty id', '', source, true, ''],
  ['has nothing to save in a course with an id', 'course', source, true, ''],
  ['has nothing to save when no course is open', '', null, true, ''],
  [
    'can save an id that the file of the open course has lost',
    '',
    source,
    false,
    'course',
  ],
])(
  '%s before any change',
  (_name, courseId, openSource, disabled, idBefore) => {
    const store = configureStore({ reducer: { courseBuilder } });
    const open = (id: unknown) =>
      store.dispatch(
        openCourse({
          // A course file can have no id, which the type does not tell.
          courseData: { ...defaultCourseData, courseId: id as string },
          source: openSource,
        }),
      );
    if (idBefore) open(idBefore);
    open(courseId);

    render(
      <Provider store={store}>
        <SaveSlideButton />
      </Provider>,
    );

    const button = screen.getByRole('button', { name: 'Save Files' });
    expect(button).toHaveProperty('disabled', disabled);
  },
);
