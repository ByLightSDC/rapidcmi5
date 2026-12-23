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
const maxTagLength = 50;
const tagTooLong = 'Each tag must be 50 characters or less';

const question: QuizQuestion = {
  question: 'What is the capital of France?',
  type: QuestionResponse.FreeResponse,
  typeAttributes: {
    correctAnswer: 'Paris',
    grading: QuestionGrading.Exact,
  },
  cmi5QuestionId: 'quiz_q1',
};

const openForm = async () => {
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

const removeTag = async (index: number) => {
  await act(async () => {
    fireEvent.click(screen.getAllByTestId('CancelIcon')[index]);
  });
};

const addToBank = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Add to Bank' });

describe('AddToQuizBankForm tags', () => {
  it('shows an error while there are more tags than the maximum', async () => {
    await openForm();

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

    await removeTag(maxTags);
    expect(screen.queryByText('one too many')).toBeNull();
    expect(screen.queryByText(tooManyTags)).toBeNull();
  });

  it('shows an error while a tag is longer than the maximum', async () => {
    await openForm();

    const longestTag = 'a'.repeat(maxTagLength);
    await addTag(longestTag);
    expect(screen.getByText(longestTag)).toBeTruthy();
    expect(screen.queryByText(tagTooLong)).toBeNull();
    expect(addToBank().disabled).toBe(false);

    const longTag = 'b'.repeat(maxTagLength + 1);
    await addTag(longTag);
    expect(screen.getByText(longTag)).toBeTruthy();
    expect(addToBank().disabled).toBe(true);
    expect(screen.getByText(tagTooLong)).toBeTruthy();
    expect(tagInput().getAttribute('aria-invalid')).toBe('true');

    await removeTag(1);
    expect(screen.queryByText(longTag)).toBeNull();
    expect(screen.queryByText(tagTooLong)).toBeNull();
    expect(addToBank().disabled).toBe(false);
  });

  it('shows an error while there are too many tags and one is too long', async () => {
    await openForm();

    await addTag('b'.repeat(maxTagLength + 1));
    for (let count = 1; count <= maxTags; count++) {
      await addTag(`tag ${count}`);
    }
    expect(screen.getByText(tooManyTags)).toBeTruthy();
    expect(addToBank().disabled).toBe(true);

    await removeTag(maxTags);
    expect(screen.queryByText(tooManyTags)).toBeNull();
    expect(screen.getByText(tagTooLong)).toBeTruthy();
    expect(addToBank().disabled).toBe(true);
  });
});
