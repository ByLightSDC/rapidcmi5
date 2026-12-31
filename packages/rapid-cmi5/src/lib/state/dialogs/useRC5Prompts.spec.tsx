import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { ReactNode, useContext } from 'react';
import { Provider } from 'react-redux';
import { commonAppReducer } from '@rapid-cmi5/ui';
import courseBuilder, {
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import { RC5Context } from '../course/RC5Context';
import {
  saveCourseFileModalId,
  saveCourseFileBeforeModalId,
} from './constants';
import { ViewModeEnum } from './CourseBuilderTypes';
import { useRC5Prompts } from './useRC5Prompts';

type Prompts = ReturnType<typeof useRC5Prompts>;

const leave: [string, (prompts: Prompts) => void][] = [
  ['another course', (prompts) => prompts.promptChangeCourse('beta')],
  ['Create Course', (prompts) => prompts.promptCreateCourse()],
  ['Export course', (prompts) => prompts.promptDownloadCourseCMI5Zip()],
  ['the player', (prompts) => prompts.promptTestInPlayer()],
  ['Git', (prompts) => prompts.promptNavAway(ViewModeEnum.GitEditor)],
];

it.each(leave)(
  'requests a save for an edit that is marked by the same click, before %s',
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
    expect(store.getState().commonApp.modal.meta?.notify).toBeTruthy();
  },
);

it.each(leave)(
  'stops before %s when a field refuses its text',
  (_name, prompt) => {
    const sendMessage = jest.fn();
    const store = configureStore({
      reducer: { courseBuilder, commonApp: commonAppReducer },
    });
    const Page = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>
        <RC5Context.Provider
          value={{
            ...useContext(RC5Context),
            getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
            sendMessage,
          }}
        >
          {children}
        </RC5Context.Provider>
      </Provider>
    );
    const { result } = renderHook(useRC5Prompts, { wrapper: Page });
    act(() => prompt(result.current));
    expect([saveCourseFileModalId, saveCourseFileBeforeModalId]).toContain(
      store.getState().commonApp.modal.type,
    );
    expect(sendMessage).not.toHaveBeenCalled();
  },
);
