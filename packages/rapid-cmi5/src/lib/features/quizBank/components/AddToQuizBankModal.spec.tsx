/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import {
  QuestionGrading,
  QuestionResponse,
  QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';
import { ApiProviders, commonAppReducer, lightTheme } from '@rapid-cmi5/ui';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { AddToQuizBankForm } from './AddToQuizBankModal';

const maxTags = 20;
const tooManyTags = 'You can add up to 20 tags';

const question: QuizQuestion = {
  question: 'What is the capital of France?',
  type: QuestionResponse.FreeResponse,
  typeAttributes: {
    correctAnswer: 'Paris',
    grading: QuestionGrading.Exact,
  },
  cmi5QuestionId: 'quiz_q1',
};

const tagInput = () => screen.getByLabelText(/^Tags/);

const addTag = async (tag: string) => {
  await act(async () => {
    fireEvent.change(tagInput(), { target: { value: tag } });
  });
  await act(async () => {
    fireEvent.keyDown(tagInput(), { key: 'Enter' });
  });
};

describe('AddToQuizBankForm tags', () => {
  it('shows an error while there are more tags than the maximum', async () => {
    const store = configureStore({ reducer: { commonApp: commonAppReducer } });
    await act(async () => {
      render(
        <Provider store={store}>
          <ThemeProvider theme={lightTheme}>
            <ApiProviders>
              <AddToQuizBankForm question={question} closeModal={jest.fn()} />
            </ApiProviders>
          </ThemeProvider>
        </Provider>,
      );
    });

    for (let count = 1; count <= maxTags; count++) {
      await addTag(`tag ${count}`);
    }
    expect(screen.getByText(`tag ${maxTags}`)).toBeTruthy();
    expect(screen.queryByText(tooManyTags)).toBeNull();
    expect(tagInput().getAttribute('aria-invalid')).toBe('false');

    await addTag('one too many');
    expect(screen.getByText('one too many')).toBeTruthy();
    expect(screen.getByText(tooManyTags)).toBeTruthy();
    expect(tagInput().getAttribute('aria-invalid')).toBe('true');

    await act(async () => {
      fireEvent.click(screen.getAllByTestId('CancelIcon')[maxTags]);
    });
    expect(screen.queryByText('one too many')).toBeNull();
    expect(screen.queryByText(tooManyTags)).toBeNull();
  });
});
