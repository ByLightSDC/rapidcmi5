import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import { lightTheme } from '@rapid-cmi5/ui';
import {
  QuestionGrading,
  QuestionResponse,
  QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';

import { AddToQuizBankForm } from './AddToQuizBankModal';

const mockCreateQuestion = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  // The question bank is a remote service.
  useQuizBankApi: () => ({ createQuestion: mockCreateQuestion }),
}));

const question: QuizQuestion = {
  type: QuestionResponse.FreeResponse,
  cmi5QuestionId: 'q1',
  question: 'Which lake is the deepest?',
  typeAttributes: {
    correctAnswer: 'Baikal',
    grading: QuestionGrading.Exact,
  },
};

// The quiz behind the dialog gives it a new element each time it renders.
const element = () => (
  <ThemeProvider theme={lightTheme}>
    <NotificationsProvider>
      <AddToQuizBankForm question={question} closeModal={jest.fn()} />
    </NotificationsProvider>
  </ThemeProvider>
);

const addTag = (tag: string) =>
  act(async () => {
    const input = screen.getByRole('textbox', { name: /Tags/ });
    fireEvent.change(input, { target: { value: tag } });
    fireEvent.keyDown(input, { key: 'Enter' });
  });

it('adds the question with the tags that are left after the quiz renders again', async () => {
  const { rerender } = render(element());
  await act(async () => undefined);
  await addTag('water');
  await addTag('maps');
  await act(async () => rerender(element()));
  expect(screen.getByText('maps')).toBeTruthy();

  await act(async () => {
    fireEvent.click(screen.getAllByTestId('CancelIcon')[0]);
  });
  await act(async () => rerender(element()));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add to Bank' }));
  });

  expect(mockCreateQuestion.mock.calls).toEqual([[true, ['maps'], question]]);
});
