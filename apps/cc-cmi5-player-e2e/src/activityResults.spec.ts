import type { Page } from '@playwright/test';
import { expect, test } from './support/test';

/** The names of the verbs that the page sends to the LMS from now on. */
function watchVerbs(page: Page) {
  const verbs: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    if (new URL(request.url()).pathname !== '/lrs/statements') return;
    const sent: { verb: { id: string } }[] = [request.postDataJSON()].flat();
    verbs.push(...sent.map(({ verb }) => verb.id.replace(/.*\//, '')));
  });
  return verbs;
}

const lesson = (kind: 'codeRunner' | 'quiz' | 'ctf', content: object) => ({
  labs: [],
  isSetUp: false,
  text: `:::${kind}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`,
});

const exercise = {
  cmi5QuizId: 'double',
  title: 'Double a number',
  description: '',
  evaluator: 'check(double)',
  student: 'const double = (n) => n * 2;',
  programmingLanguage: 'nodejs',
  languageVersion: '20',
  completionRequired: 'passed',
  moveOnCriteria: 'passed',
};

test('a code runner that is down costs no attempt', async ({
  page,
  openLesson,
}) => {
  const verbs = watchVerbs(page);
  let isDown = true;
  await page.route('**/v1/cmi5/code-runner/execute', (route) =>
    isDown
      ? route.fulfill({ status: 503, json: { message: 'Down' } })
      : route.fulfill({
          json: {
            success: true,
            stdout: 'All right',
            stderr: '',
            cmpinfo: '',
            outcome: 0,
          },
        }),
  );
  await openLesson(lesson('codeRunner', exercise));

  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await submit.click();
  await expect(page.getByText('Your code could not be run')).toBeVisible();

  isDown = false;
  await submit.click();
  await expect(page.getByText('All right')).toBeVisible();
  await expect(page.getByText('Your code could not be run')).toBeHidden();
  await expect.poll(() => verbs).toContain('activityPassed');
  expect(verbs).not.toContain('activityFailed');
});

test('a quiz with a passing mark of 0 is passed with a wrong answer', async ({
  page,
  openLesson,
}) => {
  const verbs = watchVerbs(page);
  await openLesson(
    lesson('quiz', {
      cmi5QuizId: 'lakes',
      title: 'Lakes',
      completionRequired: 'passed',
      moveOnCriteria: 'passed',
      passingScore: 0,
      questions: [
        {
          cmi5QuestionId: 'lakes-1',
          question: 'Which lake is the deepest?',
          type: 'freeResponse',
          typeAttributes: { correctAnswer: 'Baikal', grading: 'exact' },
        },
      ],
    }),
  );

  await page.getByPlaceholder('Your Answer...').fill('Como');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Passed', { exact: true })).toBeVisible();
  await expect.poll(() => verbs).toContain('activityPassed');
  expect(verbs).not.toContain('activityFailed');
});

test('a flag activity without a passing mark is passed with 75%', async ({
  page,
  openLesson,
}) => {
  const verbs = watchVerbs(page);
  await openLesson(
    lesson('ctf', {
      cmi5QuizId: 'flags',
      title: 'Flags',
      completionRequired: 'passed',
      moveOnCriteria: 'passed',
      questions: [1, 2, 3, 4].map((number) => ({
        cmi5QuestionId: `flags-${number}`,
        question: `Flag ${number}?`,
        type: 'freeResponse',
        typeAttributes: { correctAnswer: 'flag', grading: 'exact' },
      })),
    }),
  );

  for (const [index, value] of ['flag', 'flag', 'flag', 'other'].entries()) {
    const name = `Answer: Flag ${index + 1}?`;
    await page.getByRole('textbox', { name, exact: true }).fill(value);
    await page.keyboard.press('Enter');
  }
  await expect(page.getByText('75%', { exact: true })).toBeVisible();
  await expect(page.getByText('Passed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Hand in' }).click();
  await expect.poll(() => verbs).toContain('activityPassed');
  expect(verbs).not.toContain('activityFailed');
});

test('a local flag grade makes no claim about a refused write', async ({
  page,
  openLesson,
  lms,
}) => {
  await openLesson(
    lesson('ctf', {
      cmi5QuizId: 'flags',
      title: 'Flags',
      completionRequired: 'passed',
      passingScore: 70,
      questions: [
        {
          cmi5QuestionId: 'first',
          question: 'First flag?',
          type: 'freeResponse',
          typeAttributes: { correctAnswer: 'flag', grading: 'exact' },
        },
      ],
    }),
  );
  await page.getByRole('textbox').fill('flag');
  await page.getByRole('button', { name: 'Check answer' }).click();
  lms.refusesWrites = true;
  await page.getByRole('button', { name: 'Hand in' }).click();
  await expect(page.getByText('Passed', { exact: true })).toBeVisible();
  await expect(page.getByText(/Progress not confirmed/).first()).toBeVisible();
  expect(await page.getByText('Your score was submitted.').count()).toBe(0);
});

test('a refused program save warns the learner and keeps the draft', async ({
  page,
  openLesson,
  lms,
}) => {
  await openLesson(lesson('codeRunner', exercise));
  const editor = page.getByRole('textbox', { name: /Double a number editor/ });
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
  lms.refusesWrites = true;
  await page.keyboard.insertText('const twice = 2');
  await expect(page.getByText(/Your changes could not be saved/)).toBeVisible();
  await expect(editor).toHaveValue(/const twice = 2/);
});
