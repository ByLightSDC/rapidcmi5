import { describe, expect, it } from 'vitest';
import {
  getStoredActivities,
  validateMarkdownDirectives,
} from '../codeValidators';
import { QuestionResponse, type QuizContent } from '../types/activities';
import { AdmonitionTypes } from '../types/ui';
import { gradeQuestion } from '../utils/gradeQuestion';
import { blockGuide, lessonInstructions, teachingGuide } from './guide';
import { storeBlocks } from './storedBlocks';

// A token of these texts is about four letters.
const tokensOf = (text: string) => Math.ceil(text.length / 4);

describe('the texts for an assistant', () => {
  it('stay short', () => {
    // The chat has other instructions too, and both together may have 1,000.
    expect(tokensOf(lessonInstructions)).toBeLessThanOrEqual(250);
    expect(tokensOf(blockGuide)).toBeLessThanOrEqual(450);
    expect(tokensOf(teachingGuide + blockGuide)).toBeLessThanOrEqual(800);
  });

  it('asks for method hints and plausible wrong options', () => {
    expect(teachingGuide).toContain(
      'A hint before the answer names the method without giving the answer away.',
    );
    expect(teachingGuide).toContain('Base wrong options on typical mistakes');
  });

  it('show blocks that a course can store', () => {
    const { markdown, problems, quizzes, labs } = storeBlocks(blockGuide, {
      newId: () => 'guide',
    });
    expect(problems).toEqual([]);
    expect({ quizzes, labs }).toEqual({ quizzes: 1, labs: 1 });
    expect(validateMarkdownDirectives(markdown)).toEqual([]);
  });

  it('show every kind of question, each with the answer that it names', () => {
    const { markdown } = storeBlocks(blockGuide, { newId: () => 'guide' });
    const quiz = getStoredActivities(markdown).find(
      ({ name }) => name === 'quiz',
    )?.data as QuizContent;
    const answers: Record<string, unknown> = {
      multipleChoice: 1,
      selectAll: [0, 2],
      trueFalse: 'False',
      number: '62',
      freeResponse: 'SSH-keygen ',
      matching: ['finds the address of a name', 'gives a device its address'],
    };
    expect(new Set(quiz.questions.map(({ type }) => type))).toEqual(
      new Set(Object.values(QuestionResponse)),
    );
    for (const question of quiz.questions) {
      if (question.typeAttributes.grading === 'none') continue;
      expect(gradeQuestion(question, answers[question.type] as never)).toBe(
        true,
      );
    }
  });

  it('name every kind of box', () => {
    const kinds = /A box: (.*?)\./.exec(blockGuide)?.[1].split(/, | or /);
    expect(kinds?.sort()).toEqual([...AdmonitionTypes].sort());
  });
});
