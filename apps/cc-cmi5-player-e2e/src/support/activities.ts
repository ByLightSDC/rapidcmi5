export function activity(kind: string, data: object) {
  const content = {
    cmi5QuizId: kind,
    completionRequired: 'passed',
    moveOnCriteria: 'passed',
    ...data,
  };
  return `:::${kind}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`;
}

export const activityText = [
  activity('quiz', {
    title: 'Lakes',
    passingScore: 75,
    questions: [
      {
        cmi5QuestionId: 'lake',
        type: 'trueFalse',
        question: 'Is Como a lake?',
        typeAttributes: { correctAnswer: 'true' },
      },
    ],
  }),
  activity('ctf', {
    title: 'Flags',
    questions: [
      {
        cmi5QuestionId: 'flag',
        type: 'freeResponse',
        question: 'Enter the flag.',
        typeAttributes: { correctAnswer: 'a', grading: 'exact' },
      },
    ],
  }),
  activity('codeRunner', {
    title: 'Double a number',
    student: 'x = 1',
    evaluator: 'print(x)',
    programmingLanguage: 'python',
    languageVersion: '3',
  }),
].join('\n\n');
