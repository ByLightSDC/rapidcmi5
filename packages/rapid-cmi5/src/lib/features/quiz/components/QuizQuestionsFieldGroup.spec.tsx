/**
 * @jest-environment jsdom
 */
import { ThemeProvider } from '@mui/material';
import {
  QuestionGrading,
  QuestionResponse,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  FormCrudType,
  lightTheme,
  tFormFieldRendererProps,
} from '@rapid-cmi5/ui';
import { act, render } from '@testing-library/react';
import { FieldValues, useForm, UseFormReturn } from 'react-hook-form';
import { QuizQuestionsFieldGroup } from './QuizQuestionsFieldGroup';

const answerField = 'questions[0].typeAttributes.correctAnswer';

let formMethods: UseFormReturn;

const QuestionForm = ({ question }: { question: object }) => {
  formMethods = useForm<FieldValues>({
    defaultValues: { questions: [question] },
  });
  return (
    <ThemeProvider theme={lightTheme}>
      <QuizQuestionsFieldGroup
        activityType={RC5ActivityTypeEnum.quiz}
        crudType={FormCrudType.edit}
        formProps={
          {
            formMethods,
            indexedArrayField: 'questions[0]',
            rowIndex: 0,
          } as tFormFieldRendererProps
        }
      />
    </ThemeProvider>
  );
};

const renderQuestion = async (type: QuestionResponse, correctAnswer: string) =>
  act(async () => {
    render(
      <QuestionForm
        question={{
          question: 'Is water wet?',
          type,
          typeAttributes: { correctAnswer, grading: QuestionGrading.Exact },
        }}
      />,
    );
  });

describe('QuizQuestionsFieldGroup true or false answer', () => {
  it.each(['False', 'True'])('keeps a stored %s answer', async (stored) => {
    await renderQuestion(QuestionResponse.TrueFalse, stored);

    expect(formMethods.getValues(answerField)).toBe(stored);
  });

  it('keeps the meaning of an answer stored in lower case', async () => {
    await renderQuestion(QuestionResponse.TrueFalse, 'false');

    expect(formMethods.getValues(answerField)).toBe('False');
  });

  it('defaults a question without an answer to True', async () => {
    await renderQuestion(QuestionResponse.TrueFalse, '');

    expect(formMethods.getValues(answerField)).toBe('True');
  });

  it('replaces the text answer when the type becomes true or false', async () => {
    await renderQuestion(QuestionResponse.FreeResponse, 'forty two');

    await act(async () => {
      formMethods.setValue('questions[0].type', QuestionResponse.TrueFalse);
    });

    expect(formMethods.getValues(answerField)).toBe('True');
  });
});
