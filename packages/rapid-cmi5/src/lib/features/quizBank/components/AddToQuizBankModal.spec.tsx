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
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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

const Dialog = () => {
  const [isOpen, setIsOpen] = useState(true);
  return isOpen ? (
    <AddToQuizBankForm
      question={question}
      closeModal={() => setIsOpen(false)}
    />
  ) : null;
};

const openForm = async () => {
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
  await act(async () => {
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <ApiProviders>
            <Dialog />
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

describe('AddToQuizBankForm keyboard', () => {
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const bank = jest.fn();

  // The network is the only part replaced, so a request here is a question that
  // reached the bank.
  beforeEach(() => {
    bank.mockReset();
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async (_url: string, request: { body: string }) => {
        bank(JSON.parse(request.body));
        return {
          status: 201,
          headers: new Map([['content-type', 'application/json']]),
          json: async () => ({}),
        };
      },
    });
  });

  afterEach(() => {
    if (originalFetch) {
      Object.defineProperty(globalThis, 'fetch', originalFetch);
    } else {
      Reflect.deleteProperty(globalThis, 'fetch');
    }
  });

  it.each([
    ['is empty', ''],
    ['holds only spaces', '   '],
  ])('sends nothing on Enter when the tag field %s', async (_, spaces) => {
    const user = userEvent.setup();
    await openForm();
    expect(addToBank().disabled).toBe(false);

    await user.click(tagInput());
    await user.keyboard(`${spaces}{Enter}`);

    expect(bank).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it.each([
    ['Enter', '{Enter}'],
    ['a comma', ','],
  ])('adds a tag on %s and sends it with Add to Bank', async (_, key) => {
    const user = userEvent.setup();
    await openForm();

    await user.click(tagInput());
    await user.keyboard(`geography${key}`);
    expect(screen.getByText('geography')).toBeTruthy();
    expect(tagInput()).toHaveProperty('value', '');
    expect(bank).not.toHaveBeenCalled();

    await user.click(addToBank());
    expect(bank).toHaveBeenCalledTimes(1);
    expect(bank).toHaveBeenCalledWith(
      expect.objectContaining({
        question: question.question,
        tags: ['geography'],
      }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['Enter', 'Enter'],
    ['a comma', ','],
  ])('adds no tag on %s while its text is composed', async (_, key) => {
    const user = userEvent.setup();
    await openForm();
    await user.click(tagInput());

    await act(async () => {
      fireEvent.compositionStart(tagInput());
      fireEvent.change(tagInput(), { target: { value: 'に' } });
    });
    await act(async () => {
      const isAllowed = fireEvent.keyDown(tagInput(), {
        key,
        isComposing: true,
      });
      // A browser answers an Enter that the field lets through with a click on
      // the button that sends the form.
      if (isAllowed && key === 'Enter') {
        fireEvent.click(addToBank());
      }
    });
    expect(screen.queryAllByTestId('CancelIcon')).toHaveLength(0);
    expect(bank).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();

    await act(async () => {
      fireEvent.change(tagInput(), { target: { value: '日本' } });
      fireEvent.compositionEnd(tagInput());
    });
    await user.keyboard('{Enter}');
    expect(screen.getAllByTestId('CancelIcon')).toHaveLength(1);
    expect(screen.getByText('日本')).toBeTruthy();
    expect(bank).not.toHaveBeenCalled();

    await user.click(addToBank());
    expect(bank).toHaveBeenCalledTimes(1);
    expect(bank).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ['日本'] }),
    );
  });

  it('adds no tag on the Enter that Safari sends after the text is composed', async () => {
    const user = userEvent.setup();
    await openForm();
    await user.click(tagInput());

    await act(async () => {
      fireEvent.compositionStart(tagInput());
      fireEvent.change(tagInput(), { target: { value: '日本' } });
      fireEvent.compositionEnd(tagInput());
    });
    await act(async () => {
      fireEvent.keyDown(tagInput(), {
        key: 'Enter',
        isComposing: false,
        keyCode: 229,
      });
    });
    expect(screen.queryAllByTestId('CancelIcon')).toHaveLength(0);
    expect(tagInput()).toHaveProperty('value', '日本');

    await user.keyboard('{Enter}');
    expect(screen.getAllByTestId('CancelIcon')).toHaveLength(1);
    expect(screen.getByText('日本')).toBeTruthy();
    expect(bank).not.toHaveBeenCalled();
  });

  it('still sends on Enter in the Public field', async () => {
    const user = userEvent.setup();
    await openForm();

    act(() => screen.getByRole('checkbox').focus());
    await user.keyboard('{Enter}');

    expect(bank).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
