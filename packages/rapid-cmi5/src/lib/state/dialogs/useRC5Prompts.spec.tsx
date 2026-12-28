import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { ReactNode, useContext } from 'react';
import { Provider } from 'react-redux';
import { commonAppReducer } from '@rapid-cmi5/ui';
import courseBuilder, {
  updateDirtyDisplay,
} from '../store/courseBuilderReducer';
import { RC5Context } from '../course/RC5Context';
import { leaveFieldModalId } from './constants';
import { ViewModeEnum } from './CourseBuilderTypes';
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

it.each([
  ['another course', true],
  ['Create Course', true],
  ['Git', true],
  // These keep the slide open, so the field keeps its text.
  ['Publish Course', false],
  ['the player', false],
])(
  'with nothing to save, asks about an unsaved field before %s: %s',
  (name, isAsked) => {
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
    act(() => new Map(leave).get(name)?.(result.current));
    const { modal } = store.getState().commonApp;
    expect(modal.type === leaveFieldModalId).toBe(isAsked);
    if (isAsked) {
      expect(modal.meta?.message).toContain('The field "Title" is not saved.');
      expect(sendMessage).not.toHaveBeenCalled();
    }
  },
);
