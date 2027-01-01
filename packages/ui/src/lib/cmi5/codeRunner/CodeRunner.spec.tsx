import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  CodeRunnerContentSchema,
  type ActivityScore,
  type AuContextProps,
  type QuizState,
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

function open({
  isTestMode = false,
  codeRunnerUrl = 'https://runner.example.com',
  title = content.title,
} = {}) {
  const scores: ActivityScore['scoreData'][] = [];
  const progress: boolean[] = [];
  render(
    <ApiProviders codeRunnerUrl={codeRunnerUrl}>
      <TextEditorContext.Provider value={PlainEditor}>
        <CodeRunner
          auProps={{
            isAuthenticated: true,
            isTestMode,
            setProgress: (isDone: boolean) => progress.push(isDone),
            submitScore: ({ scoreData }: ActivityScore) =>
              scores.push(scoreData),
          }}
          content={{ ...content, title }}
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

function draft(auProps: Partial<AuContextProps>, program = content) {
  return (
    <ApiProviders codeRunnerUrl="https://runner.example.com">
      <TextEditorContext.Provider value={PlainEditor}>
        <CodeRunner
          content={program}
          auProps={{ isAuthenticated: true, activeTab: 1, ...auProps }}
        />
      </TextEditorContext.Provider>
    </ApiProviders>
  );
}

describe('CodeRunner', () => {
  it('waits for the saved program before allowing edits or submission', async () => {
    let finish!: (value: QuizState) => void;
    const pending = new Promise<QuizState>((resolve) => {
      finish = resolve;
    });
    render(draft({ getActivityCache: () => pending }));
    expect(screen.getByText('Loading program...')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
    finish({ quizId: 'runner', slideNumber: 1, answers: ['saved'] });
    expect(await screen.findByDisplayValue('saved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeTruthy();
  });

  it('keeps drafts separate when old runners share a grade id', async () => {
    const drafts = new Map<string, QuizState>();
    const cache: Partial<AuContextProps> = {
      getActivityCache: async (_, state) =>
        state && 'quizId' in state ? (drafts.get(state.quizId) ?? null) : null,
      setActivityCache: (_, state) => {
        if (state && typeof state !== 'string' && 'quizId' in state)
          drafts.set(state.quizId, state);
      },
    };
    const old = { ...content, cmi5QuizId: 'code-runner-activity-1' };
    const openBoth = (student: string) =>
      render(
        <>
          {draft(cache, { ...old, rc5id: 'first', student })}
          {draft(cache, { ...old, rc5id: 'second', student: 'second starter' })}
        </>,
      );
    const view = openBoth('first starter');
    fireEvent.change(await screen.findByDisplayValue('first starter'), {
      target: { value: 'edited' },
    });
    view.unmount();
    openBoth('corrected starter');
    expect(await screen.findByDisplayValue('edited')).toBeTruthy();
    expect(screen.getByDisplayValue('second starter')).toBeTruthy();
  });

  it('restores an edited or empty program without sending it as a result', async () => {
    let saved: QuizState | undefined;
    const save = jest.fn();
    const openDraft = async () => {
      const view = render(
        <ApiProviders codeRunnerUrl="https://runner.example.com">
          <TextEditorContext.Provider value={PlainEditor}>
            <CodeRunner
              content={content}
              auProps={{
                isAuthenticated: true,
                activeTab: 1,
                getActivityCache: async () => saved ?? null,
                setActivityCache: (_, state) => {
                  if (state && typeof state !== 'string' && 'quizId' in state)
                    saved = state;
                  save();
                },
              }}
            />
          </TextEditorContext.Provider>
        </ApiProviders>,
      );
      await waitFor(() =>
        expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe(
          saved?.answers?.[0] ?? content.student,
        ),
      );
      return view.unmount;
    };
    let leave = await openDraft();
    expect(screen.getByDisplayValue(content.student)).toBeTruthy();
    for (const value of ['  let x = 5;\n', '']) {
      save.mockClear();
      fireEvent.change(screen.getByRole('textbox'), { target: { value } });
      expect(save).not.toHaveBeenCalled();
      leave();
      expect(saved).toMatchObject({ slideNumber: 1, answers: [value] });
      leave = await openDraft();
      expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe(
        value,
      );
    }
    expect(sentCode).toEqual([]);
  });

  it('sends no code and awards no credit without a service in preview', async () => {
    const { progress, scores } = open({
      isTestMode: true,
      codeRunnerUrl: '',
    });
    await submit();
    expect(sentCode).toEqual([]);
    expect(progress).toEqual([]);
    expect(scores).toEqual([]);
  });

  it('explains that preview cannot run code without a configured service', () => {
    open({ isTestMode: true, codeRunnerUrl: '' });
    expect(
      screen.queryByText(/Code runs on the configured service/),
    ).toBeNull();
    expect(screen.getByText(/No code service is configured/)).toBeTruthy();
    expect(screen.getByText('Double a number')).toBeTruthy();
    expect(screen.getByDisplayValue(content.student)).toBeTruthy();
    expect(screen.getByText(/Run your code in the LMS/)).toBeTruthy();
    expect(
      screen.getByText(/Your score and progress are not recorded/),
    ).toBeTruthy();
  });

  it('explains where code runs and what preview records', async () => {
    answers = [{ status: 200, body: result }];
    open({ isTestMode: true });
    expect(
      screen.getByText(/Code runs on the configured service/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Your score and progress are not recorded/),
    ).toBeTruthy();
    await submit();
    expect(sentCode).toEqual([content.student + '\n' + content.evaluator]);
  });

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

it('keeps the language without repeating the default runner title', () => {
  open({ title: 'Code Runner' });
  expect(screen.getByText('Code Runner · nodejs')).toBeTruthy();
  expect(screen.queryByText('Code Runner')).toBeNull();
});

it('shows a custom runner title', () => {
  open();
  expect(screen.getByText('Double a number')).toBeTruthy();
});
