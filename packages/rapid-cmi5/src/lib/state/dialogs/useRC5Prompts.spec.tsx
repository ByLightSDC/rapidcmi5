import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { commonAppReducer } from '@rapid-cmi5/ui';
import courseBuilder, {
  updateDirtyDisplay,
} from '../../../redux/courseBuilderReducer';
import { ViewModeEnum } from '../../course-builder/CourseBuilderTypes';
import { useRC5Prompts } from './useRC5Prompts';

type Prompts = ReturnType<typeof useRC5Prompts>;

const leave: [string, (prompts: Prompts) => void][] = [
  ['another course', (prompts) => prompts.promptChangeCourse('beta')],
  ['Create Course', (prompts) => prompts.promptCreateCourse()],
  ['Publish Course', (prompts) => prompts.promptDownloadCourseCMI5Zip()],
  ['the player', (prompts) => prompts.promptTestInPlayer()],
  ['Git', (prompts) => prompts.promptNavAway(ViewModeEnum.GitEditor)],
];

it.each(leave)(
  'asks to save an edit that is marked by the same click, before %s',
  (_name, prompt) => {
    const store = configureStore({
      reducer: { courseBuilder, commonApp: commonAppReducer },
    });
    const { result } = renderHook(useRC5Prompts, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    });
    act(() => {
      store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
      prompt(result.current);
    });
    expect(store.getState().commonApp.modal.meta?.title).toBe(
      'Save Changes First?',
    );
  },
);
