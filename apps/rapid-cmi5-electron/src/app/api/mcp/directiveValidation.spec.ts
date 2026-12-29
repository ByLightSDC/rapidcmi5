import type {
  DirectiveName,
  getValidDirectiveMap,
  validateMarkdownDirectives,
} from '@rapid-cmi5/cmi5-build-common';
import { build } from 'esbuild';

type Bundle = typeof import('./directiveValidation') & {
  getValidDirectiveMap: typeof getValidDirectiveMap;
  validateMarkdownDirectives: typeof validateMarkdownDirectives;
};

let checks: Bundle;

// The test setup replaces the Markdown parser with a mock, so the checks are
// bundled with the real one first.
beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        export * from './directiveValidation';
        export {
          getValidDirectiveMap,
          validateMarkdownDirectives,
        } from '@rapid-cmi5/cmi5-build-common';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
  });
  const bundle = { exports: {} as Bundle };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    bundle,
    bundle.exports,
    require,
  );
  checks = bundle.exports;
}, 60_000);

/** The field and the complaint about it. The whole block has an empty field. */
type Issue = [field: string, message: string];

const inDesktopWords = (name: string, issues: Issue[]) =>
  issues.map(
    ([field, message]) => `:::${name}${field && ` ${field}`}: ${message}`,
  );
const inEditorWords = (issues: Issue[]) =>
  issues.map(([field, message]) => `${field || '(root)'} ${message}`);

const slideWith = (name: string, body: string) => `:::${name}\n${body}\n:::\n`;
const fenced = (text: string) => `\`\`\`json\n${text}\n\`\`\``;
const slideOf = (name: string, content: unknown) =>
  slideWith(name, fenced(JSON.stringify(content, null, 2)));

/**
 * Gives the answers of the desktop tools and of the source view for one slide,
 * and the blocks that the build and the player find in it.
 */
function answersFor(slide: string) {
  const desktop = checks.validateDirectivesInMarkdown(slide);
  expect(desktop.ok).toBe(desktop.errors.length === 0);
  return {
    desktop: desktop.errors.map(({ message }) => message),
    editor: checks
      .validateMarkdownDirectives(slide)
      .map(({ message }) => message),
    used: checks.getValidDirectiveMap(slide),
  };
}

const base = {
  rc5id: 'block-1',
  ksats: [
    {
      element_identifier: 'K0001',
      element_type: 'knowledge',
      title: 'Networks',
      text: 'Knowledge of networks.',
      doc_identifier: 'example',
    },
  ],
  moveOnCriteria: 'passed',
};
const quizQuestion = {
  question: 'What is 2 + 2?',
  type: 'number',
  typeAttributes: {
    correctAnswer: 4,
    grading: 'exact',
    options: [{ text: '4', correct: true }],
    matching: [{ option: 'a', response: 'b' }],
    shuffleAnswers: true,
  },
  cmi5QuestionId: 'question-1',
};
const ctfQuestion = {
  title: 'First flag',
  question: 'What is the flag?',
  type: 'freeResponse',
  typeAttributes: {
    correctAnswer: 'flag',
    grading: 'exact',
    options: [{ text: 'flag', correct: true }],
  },
  cmi5QuestionId: 'question-1',
};
const quiz = {
  ...base,
  title: 'Sums',
  questions: [quizQuestion],
  cmi5QuizId: 'quiz-1',
  completionRequired: 'passed',
  passingScore: 80,
  metadata: 'none',
};
const ctf = {
  ...base,
  title: 'Flags',
  questions: [ctfQuestion],
  cmi5QuizId: 'ctf-1',
  completionRequired: 'attempted',
  passingScore: 80,
  display: { shouldNumberQuestions: true },
};
const codeRunner = {
  ...base,
  title: 'Hello',
  description: 'Print a line.',
  evaluator: 'check()',
  student: 'print()',
  cmi5QuizId: 'code-1',
  programmingLanguage: 'python',
  languageVersion: '3.12',
};
const download = {
  ...base,
  files: [{ name: 'notes.txt', path: 'notes.txt', type: 'text/plain' }],
};
const scenario = {
  ...base,
  uuid: 'lab-1',
  name: 'Lab',
  promptClass: true,
  promptClassId: true,
  defaultClassId: 'class-1',
  cmi5QuizId: 'lab-quiz',
};
const consoles = { ...base, uuid: 'team-1', name: 'Team' };

/** Every field of every block with a value of the wrong kind. */
const wrong = {
  rc5id: 1,
  ksats: [{ element_type: 'other' }],
  moveOnCriteria: 'never',
  title: 1,
  description: 1,
  evaluator: 1,
  student: 1,
  questions: [{ typeAttributes: { grading: 'half', options: [{}] } }],
  cmi5QuizId: 1,
  completionRequired: 'never',
  passingScore: '80',
  metadata: 1,
  display: { shouldNumberQuestions: 'yes' },
  programmingLanguage: 1,
  languageVersion: 1,
  files: [{}],
  uuid: 1,
  name: 1,
  promptClass: 'yes',
  promptClassId: 'yes',
  defaultClassId: 1,
};

const notText = 'Invalid input: expected string, received number';
const noText = 'Invalid input: expected string, received undefined';
const notYesNo = 'Invalid input: expected boolean, received string';
const noList = 'Invalid input: expected array, received undefined';
const oneOf = (...options: string[]) =>
  `Invalid option: expected one of ${options.map((o) => `"${o}"`).join('|')}`;

const wrongBase: Issue[] = [
  ['rc5id', notText],
  ['ksats.0.element_type', oneOf('task', 'knowledge', 'skill')],
  [
    'moveOnCriteria',
    oneOf('completed', 'passed', 'completed-and-passed', 'not-applicable'),
  ],
];
const wrongQuestions = (type: string): Issue[] => [
  ['title', notText],
  ['questions.0.question', noText],
  ['questions.0.type', type],
  ['questions.0.typeAttributes.correctAnswer', 'Invalid input'],
  ['questions.0.typeAttributes.grading', oneOf('none', 'exact')],
  ['questions.0.typeAttributes.options.0.text', noText],
  [
    'questions.0.typeAttributes.options.0.correct',
    'Invalid input: expected boolean, received undefined',
  ],
  ['questions.0.cmi5QuestionId', noText],
  ['cmi5QuizId', notText],
  [
    'completionRequired',
    oneOf(
      'attempted',
      'passed',
      'completed',
      'completed-and-passed',
      'not-applicable',
    ),
  ],
  ['passingScore', 'Invalid input: expected number, received string'],
];
const wrongLabInEditor: Issue[] = [
  ...wrongBase,
  ['defaultClassId', notText],
  ['uuid', notText],
  ['name', notText],
  ['promptClassId', notYesNo],
  ['promptClass', notYesNo],
  ['cmi5QuizId', notText],
];
const noQuestions: Issue[] = [
  ['questions', noList],
  ['cmi5QuizId', noText],
  ['passingScore', 'Invalid input: expected number, received undefined'],
];
const codeFields = [
  'title',
  'description',
  'evaluator',
  'student',
  'cmi5QuizId',
  'programmingLanguage',
  'languageVersion',
];

interface Case {
  name: DirectiveName;
  what: string;
  content: unknown;
  issues: Issue[];
}

const blocks = { quiz, ctf, codeRunner, download, scenario, consoles };
const blockNames = Object.keys(blocks) as DirectiveName[];

const sameAnswers: Case[] = [
  ...blockNames.flatMap((name): Case[] => [
    { name, what: 'every field', content: blocks[name], issues: [] },
    {
      name,
      what: 'an unknown field',
      content: { ...blocks[name], other: 1 },
      issues: [],
    },
    {
      name,
      what: 'a list as its content',
      content: [],
      issues: [['', 'Invalid input: expected object, received array']],
    },
  ]),
  {
    name: 'quiz',
    what: 'wrong values',
    content: wrong,
    issues: [
      ...wrongBase,
      ...wrongQuestions(
        oneOf(
          'freeResponse',
          'number',
          'multipleChoice',
          'matching',
          'trueFalse',
          'selectAll',
        ),
      ),
      ['metadata', notText],
    ],
  },
  {
    name: 'ctf',
    what: 'wrong values',
    content: wrong,
    issues: [
      ...wrongBase,
      ...wrongQuestions('Invalid input: expected "freeResponse"'),
      ['display.shouldNumberQuestions', notYesNo],
    ],
  },
  {
    name: 'codeRunner',
    what: 'wrong values',
    content: wrong,
    issues: [
      ...wrongBase,
      ...codeFields.map((field): Issue => [field, notText]),
    ],
  },
  {
    name: 'download',
    what: 'wrong values',
    content: wrong,
    issues: [
      ...wrongBase,
      ['files.0.name', noText],
      ['files.0.path', noText],
      ['files.0.type', noText],
    ],
  },
  { name: 'quiz', what: 'no fields', content: {}, issues: noQuestions },
  { name: 'ctf', what: 'no fields', content: {}, issues: noQuestions },
  {
    name: 'codeRunner',
    what: 'no fields',
    content: {},
    issues: codeFields.map((field): Issue => [field, noText]),
  },
  {
    name: 'download',
    what: 'no fields',
    content: {},
    issues: [['files', noList]],
  },
  {
    name: 'quiz',
    what: 'no questions and a passing score above 100',
    content: { ...quiz, questions: [], passingScore: 150 },
    issues: [],
  },
  {
    name: 'ctf',
    what: 'no questions and a passing score of 0',
    content: { ...ctf, questions: [], passingScore: 0 },
    issues: [],
  },
  {
    name: 'ctf',
    what: 'a passing score of 100',
    content: { ...ctf, passingScore: 100 },
    issues: [],
  },
  {
    name: 'download',
    what: 'no files',
    content: { files: [] },
    issues: [],
  },
];

describe('answers that the desktop tools share with the editor and the player', () => {
  for (const { name, what, content, issues } of sameAnswers) {
    test(`${name} with ${what}`, () => {
      const { desktop, editor, used } = answersFor(slideOf(name, content));

      expect(desktop).toEqual(inDesktopWords(name, issues));
      expect(editor).toEqual(inEditorWords(issues));
      expect(used[name]).toHaveLength(issues.length ? 0 : 1);
    });
  }
});

const noLabName =
  'This lab has no scenario name. If it was already on the slide, that lab is the cause and not your new text: tell the author to choose its scenario in the form of the lab. For a new lab, ask the author for the name. Do not make one up.';
const labs = { scenario, consoles };
const labNames = Object.keys(labs) as (keyof typeof labs)[];

const tooShort = 'Too small: expected string to have >=1 characters';

const ownAnswers: (Omit<Case, 'issues'> & {
  desktop: Issue[];
  editor: Issue[];
})[] = [
  {
    name: 'ctf',
    what: 'a passing score above 100',
    content: { ...ctf, passingScore: 150 },
    desktop: [['passingScore', 'Too big: expected number to be <=100']],
    editor: [],
  },
  {
    name: 'ctf',
    what: 'a passing score below 0',
    content: { ...ctf, passingScore: -1 },
    desktop: [['passingScore', 'Too small: expected number to be >=0']],
    editor: [],
  },
  {
    name: 'codeRunner',
    what: 'no code',
    content: { ...codeRunner, evaluator: '', student: '' },
    desktop: [
      ['evaluator', tooShort],
      ['student', tooShort],
    ],
    editor: [],
  },
  ...labNames.flatMap((name) => [
    {
      name,
      what: 'no name',
      // The field is left out of the slide, because its value is undefined.
      content: { ...labs[name], name: undefined },
      desktop: [['name', noLabName]] as Issue[],
      editor: [['name', noText]] as Issue[],
    },
    {
      name,
      what: 'null as its name',
      content: { ...labs[name], name: null },
      desktop: [['name', noLabName]] as Issue[],
      editor: [
        ['name', 'Invalid input: expected string, received null'],
      ] as Issue[],
    },
    ...['', '   ', '\t\n', '\u00a0'].map((blank) => ({
      name,
      what: `the blank name ${JSON.stringify(blank)}`,
      content: { ...labs[name], name: blank },
      desktop: [['name', noLabName]] as Issue[],
      editor: [],
    })),
    {
      name,
      // The author has inserted the lab and has not filled in its form yet.
      what: 'the content of a lab that was just inserted',
      content: { uuid: '', name: '', moveOnCriteria: 'completed' },
      desktop: [['name', noLabName]] as Issue[],
      editor: [],
    },
    {
      name,
      what: 'spaces around its name',
      content: { ...labs[name], name: ' Lab ' },
      desktop: [],
      editor: [],
    },
    {
      name,
      what: 'no fields',
      content: {},
      desktop: [
        ['uuid', noText],
        ['name', noLabName],
      ] as Issue[],
      editor: [
        ['uuid', noText],
        ['name', noText],
      ] as Issue[],
    },
  ]),
  {
    name: 'scenario',
    what: 'wrong values',
    content: wrong,
    desktop: [
      ...wrongBase,
      ['uuid', notText],
      ['name', notText],
      ['promptClass', notYesNo],
      ['defaultClassId', notText],
      ['cmi5QuizId', notText],
    ],
    editor: wrongLabInEditor,
  },
  {
    name: 'consoles',
    what: 'wrong values',
    content: wrong,
    desktop: [...wrongBase, ['uuid', notText], ['name', notText]],
    editor: wrongLabInEditor,
  },
];

describe('answers of the desktop tools that differ from the editor and the player', () => {
  for (const { name, what, content, desktop, editor } of ownAnswers) {
    test(`${name} with ${what}`, () => {
      const answers = answersFor(slideOf(name, content));

      expect(answers.desktop).toEqual(inDesktopWords(name, desktop));
      expect(answers.editor).toEqual(inEditorWords(editor));
      expect(answers.used[name]).toHaveLength(editor.length ? 0 : 1);
    });
  }
});

describe.each(blockNames)('the body of a %s block', (name) => {
  test.each([
    ['is missing', ''],
    ['is a heading', '# Title'],
    ['is an empty code block', fenced('')],
  ])('%s', (_what, body) => {
    const { desktop, editor, used } = answersFor(slideWith(name, body));

    expect(desktop).toEqual([
      `:::${name} body must be a fenced JSON code block matching the directive's schema.`,
    ]);
    expect(editor).toEqual(['Invalid JSON']);
    expect(used[name]).toEqual([]);
  });

  test('is not JSON', () => {
    const { desktop, editor, used } = answersFor(
      slideWith(name, fenced('{ "title": ')),
    );

    expect(desktop).toEqual([
      `:::${name} contains invalid JSON. Body must be a fenced JSON code block.`,
    ]);
    expect(editor).toEqual(['Invalid JSON']);
    expect(used[name]).toEqual([]);
  });

  test('is JSON in a paragraph', () => {
    const { desktop, editor, used } = answersFor(
      slideWith(name, JSON.stringify(blocks[name], null, 2)),
    );

    expect(desktop).toEqual([]);
    expect(editor).toEqual([]);
    expect(used[name]).toEqual([blocks[name]]);
  });
});

test('reads only the activity blocks of a slide', () => {
  const slide = [
    slideWith('note', 'Some text.'),
    slideOf('quiz', {}),
    slideOf('download', download),
  ].join('\n');
  const { desktop, editor, used } = answersFor(slide);

  expect(desktop).toEqual(inDesktopWords('quiz', noQuestions));
  expect(editor).toEqual(inEditorWords(noQuestions));
  expect(used).toEqual({
    quiz: [],
    ctf: [],
    codeRunner: [],
    download: [download],
    scenario: [],
    consoles: [],
  });
});
