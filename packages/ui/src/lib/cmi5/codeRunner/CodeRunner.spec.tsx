import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  CodeRunnerContentSchema,
  type ActivityScore,
} from '@rapid-cmi5/cmi5-build-common';
import { ApiProviders } from '../../contexts/ApiContext';
import {
  TextEditorContext,
  type TextEditorProps,
} from '../../forms/MonacoEditor';
import { CodeRunner } from './CodeRunner';

// The providers and the client are real. Only the network is replaced, so each
// case answers the request that the code runner would receive.

const content = CodeRunnerContentSchema.parse({
  cmi5QuizId: 'double',
  title: 'Double a number',
  description: '',
  evaluator: 'check(double)',
  student: 'const double = () => 0;',
  programmingLanguage: 'nodejs',
  languageVersion: '20',
});

const result = {
  success: true,
  stdout: 'All right',
  stderr: '',
  cmpinfo: '',
  outcome: 0,
};

type Answer = {
  status: number;
  type?: string;
  body: unknown;
  /** The runner answers only after this. */
  after?: Promise<void>;
};

let answers: (Answer | Error)[];
let sentCode: string[];
const windowFetch = window.fetch;

beforeEach(() => {
  answers = [];
  sentCode = [];
  const answerRequest = async (_url: string, init: { body: string }) => {
    sentCode.push(JSON.parse(init.body).submissionContent);
    const answer = answers.shift() ?? new Error('No answer is left.');
    if (answer instanceof Error) throw answer;
    const { status, type = 'application/json', body, after } = answer;
    await after;
    return {
      status,
      headers: { get: () => type },
      json: async () => body,
      text: async () => body,
    };
  };
  Object.assign(window, { fetch: answerRequest });
});

afterEach(() => {
  window.fetch = windowFetch;
});

const PlainEditor = ({ value, onChange }: TextEditorProps) => (
  <textarea
    value={value}
    onChange={(event) => onChange?.(event.target.value)}
  />
);

function open() {
  const scores: ActivityScore['scoreData'][] = [];
  const progress: boolean[] = [];
  render(
    <ApiProviders codeRunnerUrl="https://runner.example.com">
      <TextEditorContext.Provider value={PlainEditor}>
        <CodeRunner
          auProps={{
            isAuthenticated: true,
            setProgress: (isDone: boolean) => progress.push(isDone),
            submitScore: ({ scoreData }: ActivityScore) =>
              scores.push(scoreData),
          }}
          content={content}
        />
      </TextEditorContext.Provider>
    </ApiProviders>,
  );
  return { scores, progress };
}

const submit = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
  });

const notRun = 'Your code could not be run';

describe('CodeRunner', () => {
  it.each<[string, Answer | Error]>([
    ['cannot be reached', new TypeError('Failed to fetch')],
    ['answers with an error', { status: 503, body: { message: 'Down' } }],
    [
      'is replaced by a web page',
      { status: 200, type: 'text/html', body: '<p>Back soon</p>' },
    ],
    ['answers without a result', { status: 200, body: { message: 'Down' } }],
  ])('submits nothing when the runner %s', async (_, failure) => {
    answers = [failure, { status: 200, body: result }];
    const { scores, progress } = open();
    const code = 'const double = (n) => n * 2;';
    fireEvent.change(screen.getByRole('textbox'), { target: { value: code } });

    await submit();
    expect(screen.queryByText(notRun)).not.toBeNull();
    expect(screen.queryByText('Execution Failed')).toBeNull();
    expect(scores).toEqual([]);
    expect(progress).toEqual([]);

    await submit();
    expect(screen.queryByText(notRun)).toBeNull();
    expect(sentCode).toEqual(Array(2).fill(`${code}\n${content.evaluator}`));
    expect(scores).toEqual([{ isSuccess: true, message: 'All right' }]);
    expect(progress).toEqual([true]);
  });

  it('runs the code once for two clicks on Submit', async () => {
    let finish: () => void = () => undefined;
    const after = new Promise<void>((resolve) => (finish = resolve));
    answers = [
      { status: 200, body: result, after },
      { status: 200, body: result },
    ];
    const { scores } = open();
    const button = screen.getByRole('button', { name: 'Submit' });

    await act(async () => {
      fireEvent.click(button);
    });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(sentCode).toHaveLength(1);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe(
      'Your code is running.',
    );
    expect(button.textContent).toBe('Running…');

    await act(async () => finish());
    expect(scores).toEqual([{ isSuccess: true, message: 'All right' }]);
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(button.textContent).toBe('Submit');
  });

  it.each([
    ['fails', { stderr: 'Expected 4' }, 'Expected 4', 'Execution Failed'],
    [
      'does not compile',
      { cmpinfo: 'Missing bracket' },
      'Missing bracket',
      'Compilation Error',
    ],
  ])('submits code that %s', async (_, output, message, title) => {
    answers = [
      {
        status: 200,
        body: { ...result, stdout: '', success: false, ...output },
      },
    ];
    const { scores } = open();

    await submit();
    expect(screen.queryByText(title)).not.toBeNull();
    expect(screen.queryByText(notRun)).toBeNull();
    expect(scores).toEqual([{ isSuccess: false, message }]);
  });
});
