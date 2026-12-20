import {
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import { isMissingCorrectOption } from './quizQuestionRules';

const isMissing = (options: unknown) =>
  isMissingCorrectOption(
    QuestionResponse.MultipleChoice,
    QuestionGrading.Exact,
    options,
  );

describe('isMissingCorrectOption', () => {
  it.each([[''], ['One'], [5], [{ text: 'One', correct: true }], [null]])(
    'counts %j as no options',
    (options) => {
      expect(isMissing(options)).toBe(true);
    },
  );

  it('skips empty entries', () => {
    expect(isMissing([null, undefined])).toBe(true);
    expect(isMissing([null, { text: 'One', correct: false }])).toBe(true);
    expect(isMissing([null, { text: 'One', correct: true }])).toBe(false);
  });
});
