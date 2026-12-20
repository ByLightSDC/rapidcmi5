import { render, renderHook, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import {
  QuestionResponse,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { FormCrudType } from '@rapid-cmi5/ui';
import { QuizQuestionsFieldGroup } from './QuizQuestionsFieldGroup';

jest.mock('@rapid-cmi5/ui', () => ({
  FormCrudType: { edit: 'edit', view: 'view' },
  FormControlTextField: () => null,
  FormControlSelectField: () => null,
}));

it('preserves an existing false answer and initializes the next row when its index changes', async () => {
  const { result } = renderHook(() =>
    useForm<Record<string, unknown>>({
      defaultValues: {
        questions: [
          {
            type: QuestionResponse.TrueFalse,
            typeAttributes: { correctAnswer: 'False' },
          },
          { type: QuestionResponse.TrueFalse, typeAttributes: {} },
        ],
      },
    }),
  );
  const row = (index: number) => (
    <QuizQuestionsFieldGroup
      crudType={FormCrudType.edit}
      activityType={RC5ActivityTypeEnum.quiz}
      formProps={{
        formMethods: result.current,
        fieldName: 'questions',
        indexedArrayField: `questions.${index}`,
        indexedErrors: {},
        placeholder: '',
        readOnly: false,
      }}
    />
  );
  const { rerender } = render(row(0));
  expect(
    result.current.getValues('questions.0.typeAttributes.correctAnswer'),
  ).toBe('False');
  rerender(row(1));
  await waitFor(() =>
    expect(
      result.current.getValues('questions.1.typeAttributes.correctAnswer'),
    ).toBe('True'),
  );
});
