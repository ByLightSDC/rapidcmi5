import {
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import { getAnswerProblems, getQuestionProblems } from './quizQuestionProblems';
import {
  completeQuestion,
  isMissingCorrectOption,
  readTrueFalse,
} from './quizQuestionRules';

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

describe('the right answer of a question with options', () => {
  const problems = (type: string, marks: unknown[], grading = 'exact') =>
    getAnswerProblems(
      JSON.parse(
        JSON.stringify({
          type,
          question: 'A',
          typeAttributes: {
            grading,
            options: marks.map((correct) => ({ text: 'One', correct })),
          },
        }),
      ),
    );

  it.each([
    ['multipleChoice', [false, null], ['Mark at least one option as correct']],
    ['multipleChoice', [true, false], []],
    ['multipleChoice', [true, true], ['Mark only one option as correct']],
    ['selectAll', [false, false], ['Mark at least one option as correct']],
    ['selectAll', [true, true], []],
  ])('of %s with the marks %j gives %j', (type, marks, expected) => {
    expect(problems(type, marks)).toEqual(expected);
    expect(problems(type, marks, 'none')).toEqual([]);
  });
});

describe('readTrueFalse', () => {
  it.each([
    [true, 'True'],
    [' TRUE ', 'True'],
    [false, 'False'],
    ['false', 'False'],
    [undefined, undefined],
    [null, undefined],
    ['', undefined],
    ['maybe', undefined],
    [0, undefined],
  ])('reads %j as %j', (answer, expected) => {
    expect(readTrueFalse(answer)).toBe(expected);
  });
});

describe('completeQuestion', () => {
  it('keeps pairs that are not a list', () => {
    const question = JSON.parse(
      '{"type":"matching","question":"A","typeAttributes":{"matching":"One"}}',
    );
    expect(completeQuestion(question)).toEqual(question);
  });

  it.each([
    ['options', 'multipleChoice', { text: 'Keep', correct: true, note: 'n' }],
    ['matching', 'matching', { option: 'Keep', response: 'Yes', note: 'n' }],
  ])(
    'keeps a single entry of %s that is not in a list',
    (list, type, entry) => {
      const stored = JSON.stringify({
        type,
        typeAttributes: { [list]: entry },
      });
      expect(completeQuestion(JSON.parse(stored)).typeAttributes).toEqual({
        [list]: [entry],
      });
    },
  );

  it.each([
    '{"type":"multipleChoice","question":"A","typeAttributes":{"options":[["One"],[]]}}',
    '{"type":"matching","question":"A","typeAttributes":{"matching":[["One"],[]]}}',
    '{"type":"matching","question":"A","typeAttributes":["One"]}',
    '{"type":"trueFalse","question":"A","typeAttributes":["One"]}',
  ])('keeps the lists in %s', (stored) => {
    expect(JSON.stringify(completeQuestion(JSON.parse(stored)))).toBe(stored);
  });

  it('keeps an answer that no learner could match', () => {
    const question = {
      type: QuestionResponse.TrueFalse,
      typeAttributes: { correctAnswer: 'maybe' },
    };
    expect(completeQuestion(question)).toEqual(question);
  });
});

describe('getQuestionProblems', () => {
  it.each(['{}', '{"typeAttributes":null}', '{"type":"unknown"}'])(
    'finds that %s has no question text',
    (stored) => {
      expect(Object.keys(getQuestionProblems(JSON.parse(stored)))).toContain(
        'question',
      );
    },
  );
});

describe('a graded number question', () => {
  const problems = (correctAnswer: string | number) =>
    getAnswerProblems({
      question: 'How many?',
      type: QuestionResponse.Number,
      typeAttributes: { grading: QuestionGrading.Exact, correctAnswer },
    });

  it.each(['', '   ', 'abc', 'Infinity'])('warns about %j', (answer) => {
    expect(problems(answer)).toContain('Enter a number as the correct answer');
  });

  it.each([0, '0', ' -1.5 '])('accepts %j', (answer) => {
    expect(problems(answer)).toEqual([]);
  });
});
