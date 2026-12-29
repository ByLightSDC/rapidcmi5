import { execFileSync } from 'node:child_process';
import { compileFunction } from 'node:vm';
import * as YAML from 'yaml';
import type { AnsweredItem } from './mergeCheck';
import type { Choice, ReviewItem, Sources } from './mergeReview';

// The editor test setup substitutes the Markdown parser, so the real one is bundled.
// The bundler refuses the test page's byte arrays, so it runs in a process of its own.
// The merge gets a check that also notes what it was given.
const bundle = execFileSync(
  process.execPath,
  [
    '-e',
    `const noted = {
      name: 'noted',
      setup(build) {
        build.onResolve({ filter: /^\\.\\/mergeCheck$/ }, ({ importer }) =>
          importer.endsWith('mergeReview.ts')
            ? { path: 'noted', namespace: 'noted' }
            : undefined);
        build.onLoad({ filter: /./, namespace: 'noted' }, () => ({
          contents:
            'import { checkMerge as check } from "./mergeCheck";' +
            'export { refusal } from "./mergeCheck";' +
            'export const checked = [];' +
            'export const checkMerge = (input) =>' +
            '  (checked.push(input), check(input));',
          resolveDir: '.',
        }));
      },
    };
    require('esbuild').build({
      stdin: {
        contents:
          'export * from "./mergeReview"; export * from "./mergeCheck";' +
          'export { checked } from "noted";',
        resolveDir: '.',
      },
      plugins: [noted, {
        name: 'entry',
        setup: (build) => build.onResolve({ filter: /^noted$/ }, () => (
          { path: 'noted', namespace: 'noted' })),
      }],
      platform: 'node',
      bundle: true,
      format: 'cjs',
      write: false,
    }).then((built) => process.stdout.write(built.outputFiles[0].text))`,
  ],
  { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 26 },
);
type Check = typeof import('./mergeCheck');
type Core = typeof import('./mergeReview') &
  Check & { checked: Parameters<Check['checkMerge']>[0][] };
const core: { exports?: Core } = {};
compileFunction(bundle, ['module', 'require'])(core, require);
if (!core.exports) throw new Error('The bundle has no exports.');
const { checked, checkMerge, review } = core.exports;

type Values = Record<string, unknown>;
interface Slide extends Values {
  slideTitle: string;
  filepath: string;
}
interface Lesson extends Values {
  auName: string;
  dirPath: string;
  slides: Slide[];
}
interface Block extends Values {
  blockName: string;
  aus: Lesson[];
}
interface Project {
  course: Values & { blocks: Block[] };
  /** The course file was removed. */
  isGone?: boolean;
  files: Record<string, string | Uint8Array>;
  /** The folder of a second course that is inside the folder of the first one. */
  lower?: string;
  /** The titles that slides get. */
  titles?: string[];
}
const coursePath = 'birds/RC5.yaml';
const encode = (text: string | Uint8Array) =>
  typeof text === 'string' ? new TextEncoder().encode(text) : text;
/** Writes the course. The value "due" is written as it is, so it can have a tag. */
const snapshot = ({ course, files, isGone }: Project) => {
  const text = YAML.stringify(course).replace(/^due: "(!!.*)"$/m, 'due: $1');
  return new Map(
    Object.entries({ ...(!isGone && { [coursePath]: text }), ...files }).map(
      ([path, data]) => [path, encode(data)],
    ),
  );
};
const slide = (name: string, more: Values = {}): Slide => ({
  slideTitle: name,
  filepath: `birds/${name.toLowerCase()}.md`,
  ...more,
});
const lesson = (name: string, ...slides: Slide[]): Lesson => ({
  auName: name,
  dirPath: `birds/${name.toLowerCase()}`,
  slides,
});

const question = (id: string, text: string) => ({
  cmi5QuestionId: id,
  question: text,
  type: 'trueFalse',
  typeAttributes: { correctAnswer: 'true', grading: 'exact' },
});
const quiz = (first: string, second: string, id = 'quiz', intro = 'Test') =>
  `# ${intro}\n\n:::quiz\n\`\`\`json\n${JSON.stringify(
    {
      cmi5QuizId: id,
      passingScore: 80,
      questions: [question('q1', first), question('q2', second)],
    },
    null,
    1,
  )}\n\`\`\`\n:::\n`;

/** The lesson "Water" with Swan and Duck, "Woods" with Owl, a quiz, a picture and a note. */
function birds(change: (project: Project) => void = () => undefined) {
  const project: Project = {
    course: {
      courseTitle: 'Birds',
      courseTheme: { padding: 'none', width: 'full' },
      blocks: [
        {
          blockName: 'First',
          aus: [
            lesson('Water', slide('Swan'), slide('Duck')),
            lesson('Woods', slide('Owl'), slide('Quiz')),
          ],
        },
      ],
    },
    files: {
      'birds/swan.md': '# Swan\n',
      'birds/duck.md': '# Duck\n',
      'birds/owl.md': '# Owl\n',
      'birds/quiz.md': quiz('one', 'two'),
      'birds/lake.png': Uint8Array.of(0x89, 255, 0, 1),
      'notes.txt': 'notes',
    },
  };
  change(project);
  return project;
}
type Change = Parameters<typeof birds>[0];
const lessons = ({ course }: Project) => course.blocks[0].aus;
const write =
  (name: string, text: string): Change =>
  ({ files }) => {
    files[`birds/${name}.md`] = text;
  };
function removeSwan(project: Project) {
  lessons(project)[0].slides.shift();
  delete project.files['birds/swan.md'];
}

interface Case {
  base?: Change;
  mine?: Change;
  theirs?: Change;
  result?: Change;
  choices?: AnsweredItem[];
}
function check({ base, mine, theirs, result, choices = [] }: Case) {
  const [b, m, t, r] = [base, mine, theirs, result].map((change) =>
    snapshot(birds(change)),
  );
  return checkMerge({
    files: { base: b, mine: m, theirs: t },
    result: r,
    choices,
  });
}
const refused = (example: Case) => [
  ...new Set(check(example).map(({ title }) => title)),
];
function asked(
  kind: ReviewItem['kind'],
  choice: Choice,
  places: Partial<Pick<ReviewItem, 'base' | 'mine' | 'theirs'>>,
  title = 'Swan',
): AnsweredItem {
  const options: Choice[] = ['mine', 'theirs', 'both'];
  const none = { base: null, mine: null, theirs: null };
  return { id: 'item', kind, title, options, choice, ...none, ...places };
}
const at = (title: string, text?: string, name = title.toLowerCase()) => ({
  ...{ kind: 'slide' as const, path: `birds/${name}.md`, title },
  ...{ size: 1, text },
});
const three = { base: at('Swan'), mine: at('Swan'), theirs: at('Swan') };
/** The question about a lesson, or about two, with everything that it covers. */
const askedLesson = (
  choice: Choice,
  mine: string[],
  theirs: string[],
): AnsweredItem => ({
  ...{ ...asked('slide', choice, {}, 'Water'), kind: 'lesson' },
  covers: { mine, theirs },
});
const both =
  (...changes: Change[]): Change =>
  (project) =>
    changes.forEach((change) => change?.(project));

describe('slides and files', () => {
  const mine = write('swan', '# Mine\n');
  const theirs = write('duck', '# Theirs\n');
  it('accepts the changes of both sides', () => {
    expect(check({ mine, theirs, result: both(mine, theirs) })).toEqual([]);
  });
  it('refuses a result without the change of one side', () => {
    expect(refused({ mine, theirs, result: mine })).toEqual(['Duck']);
    expect(refused({ mine, theirs, result: theirs })).toEqual(['Swan']);
  });
  it.each(['# Mine\r\n', '# Mine', '\ufeff# Mine\n'])(
    'refuses other bytes in a slide: %j',
    (text) => {
      expect(refused({ mine, result: write('swan', text) })).toContain('Swan');
    },
  );
  it('tells bytes apart that are no text', () => {
    const bytes =
      (...list: number[]): Change =>
      ({ files }) => {
        files['birds/swan.md'] = Uint8Array.of(...list);
      };
    const changed = bytes(65, 255);
    expect(refused({ mine: changed, result: bytes(65, 254) })).toEqual([
      'Swan',
    ]);
    expect(check({ mine: changed, result: changed })).toEqual([]);
  });
  it('refuses a slide that both kept and the result leaves out', () => {
    expect(refused({ result: removeSwan })).toContain('Swan');
  });
  it('does not count a slide that the course file no longer lists', () => {
    const unlist: Change = (p) => lessons(p)[0].slides.shift();
    expect(refused({ mine, result: both(mine, unlist) })).toContain('Swan');
  });
  it('refuses each of two equal new slides that is missing', () => {
    const add =
      (name: string): Change =>
      (p) => {
        lessons(p)[0].slides.push(slide(name));
        p.files[slide(name).filepath] = '# Slide\n';
      };
    const example = { mine: add('Crow'), theirs: add('Rook') };
    expect(refused({ ...example, result: add('Crow') })).toEqual(['Rook']);
    const result = both(add('Crow'), add('Rook'));
    expect(check({ ...example, result })).toEqual([]);
  });
  it('needs an unlisted file at its own path', () => {
    const edit: Change = ({ files }) => (files['notes.txt'] = 'new notes');
    const elsewhere: Change = ({ files }) => {
      delete files['notes.txt'];
      files['notes-2.txt'] = 'new notes';
    };
    expect(check({ theirs: edit, result: edit })).toEqual([]);
    expect(refused({ theirs: edit })).toContain('notes.txt');
    expect(refused({ theirs: edit, result: elsewhere })).toContain('notes.txt');
    expect(refused({ result: elsewhere })).toContain('notes.txt');
  });
  it('refuses a slide or picture that the other side replaced without a choice', () => {
    const picture =
      (...list: number[]): Change =>
      ({ files }) => {
        files['birds/lake.png'] = Uint8Array.of(...list);
      };
    for (const [one, two, title] of [
      [picture(1), picture(2), 'birds/lake.png'],
      [mine, write('swan', '# Theirs\n'), 'Swan'],
    ] as const) {
      expect(refused({ mine: one, theirs: two, result: two })).toEqual([title]);
      expect(refused({ mine: one, theirs: two, result: one })).toEqual([title]);
      expect(refused({ mine: one, result: two })).toEqual([title]);
    }
    const place = { kind: 'file' as const, path: 'birds/lake.png', size: 1 };
    const lake = { ...place, title: 'birds/lake.png' };
    const example = { mine: picture(1), theirs: picture(2) };
    const choices = [asked('file', 'theirs', { mine: lake, theirs: lake })];
    expect(check({ ...example, choices, result: picture(2) })).toEqual([]);
    expect(refused({ ...example, choices, result: picture(1) })).toEqual([
      'birds/lake.png',
    ]);
  });
  it('names the slide in the words of the author and offers to end the pull', () => {
    expect(check({ mine })).toContainEqual({
      path: 'birds/swan.md',
      title: 'Swan',
      lesson: 'Water',
      course: 'Birds',
      message:
        '"Swan" in the lesson "Water" of the course "Birds" would be lost. Your project is as it was before the pull. End the pull to keep everything as it was. The changes can be merged in Source Control.',
    });
  });
});

describe('choices', () => {
  const mine = write('swan', '# Mine\n');
  const theirs = write('swan', '# Theirs\n');
  it('accepts the chosen side only', () => {
    const choices = [asked('slide', 'theirs', three)];
    expect(check({ mine, theirs, result: theirs, choices })).toEqual([]);
    expect(refused({ mine, theirs, result: mine, choices })).toContain('Swan');
  });
  it('refuses a conflict that nobody was asked about', () => {
    expect(refused({ mine, theirs, result: mine })).toEqual(['Swan']);
  });
  it('does not take a choice about another slide', () => {
    const duck = { base: at('Duck'), mine: at('Duck'), theirs: at('Duck') };
    const choices = [asked('slide', 'mine', duck, 'Duck')];
    expect(refused({ mine, theirs, result: mine, choices })).toEqual(['Swan']);
  });
  it('asks for a choice when one side removed what the other changed', () => {
    const example = { mine: removeSwan, theirs };
    expect(refused({ ...example, result: removeSwan })).toEqual(['Swan']);
    expect(refused({ ...example, result: theirs })).toContain('Swan');
    const places = { base: at('Swan'), theirs: at('Swan') };
    const removed = [asked('removal', 'mine', places)];
    const kept = [asked('removal', 'theirs', places)];
    const with_ = (choices: AnsweredItem[], result: Change) =>
      refused({ ...example, result, choices });
    expect(with_(removed, removeSwan)).toEqual([]);
    expect(with_(kept, theirs)).toEqual([]);
    expect(with_(kept, removeSwan)).toEqual(['Swan']);
  });
  it('asks for a choice when one side removed a file that the other changed', () => {
    const remove: Change = ({ files }) => delete files['notes.txt'];
    const edit: Change = ({ files }) => (files['notes.txt'] = 'new');
    const example = { mine: remove, theirs: edit };
    expect(refused({ ...example, result: remove })).toEqual(['notes.txt']);
    expect(refused({ ...example, result: edit })).toEqual(['notes.txt']);
    const place = { kind: 'file' as const, path: 'notes.txt', size: 1 };
    const theirsAt = { ...place, title: 'notes.txt' };
    const choices = [asked('file', 'mine', { theirs: theirsAt })];
    expect(check({ ...example, result: remove, choices })).toEqual([]);
  });
  it('refuses a removed slide that comes back', () => {
    expect(refused({ mine: removeSwan })).toContain('Swan');
  });
});

describe('names and places', () => {
  const edit = write('swan', '# Theirs\n');
  const rename =
    (name: string, text = '# Swan\n'): Change =>
    (p) => {
      lessons(p)[0].slides[0].filepath = `birds/${name}.md`;
      delete p.files['birds/swan.md'];
      p.files[`birds/${name}.md`] = text;
    };
  const move: Change = (p) =>
    lessons(p)[1].slides.push(...lessons(p)[0].slides.splice(0, 1));
  it('accepts a new name with the right text and place', () => {
    const example = { mine: rename('goose'), theirs: edit };
    for (const name of ['goose', 'goose-2'])
      expect(check({ ...example, result: rename(name, '# Theirs\n') })).toEqual(
        [],
      );
    expect(refused({ ...example, result: rename('goose') })).toContain('Swan');
  });
  it('refuses a slide in the wrong lesson', () => {
    expect(
      check({ mine: move, theirs: edit, result: both(move, edit) }),
    ).toEqual([]);
    expect(refused({ mine: move, theirs: edit, result: edit })).toContain(
      'Swan',
    );
    expect(refused({ theirs: edit, result: both(move, edit) })).toContain(
      'Swan',
    );
  });
  it('tells two blocks with the same new name apart', () => {
    const add: Change = ({ course }) =>
      course.blocks.push({ blockName: 'Second', aus: [lesson('Night')] });
    const title =
      (index: number): Change =>
      ({ course }) => {
        course.blocks[index].blockName = 'Part';
      };
    const moveNight: Change = ({ course: { blocks } }) =>
      blocks[0].aus.unshift(...blocks[1].aus.splice(0, 1));
    const example = {
      base: add,
      mine: both(add, title(0)),
      theirs: both(add, title(1), moveNight),
    };
    const merged = both(add, title(0), title(1));
    expect(check({ ...example, result: both(merged, moveNight) })).toEqual([]);
    expect(refused({ ...example, result: merged })).toContain('Night');
  });
  it('refuses a lost order', () => {
    const turn: Change = (p) => lessons(p)[0].slides.reverse();
    expect(
      check({ mine: turn, theirs: edit, result: both(turn, edit) }),
    ).toEqual([]);
    expect(refused({ mine: turn })).toEqual(['Swan']);
    expect(refused({ result: turn })).toEqual(['Duck']);
  });
  const crow =
    (name: string, text: string): Change =>
    (p) => {
      lessons(p)[0].slides.push({ ...slide('Crow'), filepath: name });
      p.files[name] = text;
    };
  it('refuses two slides on one path', () => {
    const [mine, theirs] = ['one', 'two'].map((s) => crow('birds/crow.md', s));
    expect(refused({ mine, theirs, result: both(mine, theirs) })).toEqual([
      'Crow',
    ]);
    const result = both(mine, crow('birds/crow-2.md', 'two'));
    expect(check({ mine, theirs, result })).toEqual([]);
  });
  it('takes the edit of a file that both sides made a slide', () => {
    const base: Change = ({ files }) => (files['birds/crow.md'] = 'old');
    const [mine, theirs] = ['old', 'new'].map((s) => crow('birds/crow.md', s));
    expect(check({ base, mine, theirs, result: theirs })).toEqual([]);
    expect(refused({ base, mine, theirs, result: mine })).toEqual(['Crow']);
  });
  it('keeps both of two new slides under names of their own', () => {
    const [mine, theirs] = ['one', 'two'].map((s) => crow('birds/crow.md', s));
    const place = { mine: at('Crow'), theirs: at('Crow') };
    const example = { mine, theirs, choices: [asked('slide', 'both', place)] };
    const copy: Change = (p) => {
      const added = { ...slide('Crow (2)'), filepath: 'birds/crow-2.md' };
      lessons(p)[0].slides.push(added);
      p.files['birds/crow-2.md'] = 'two';
    };
    expect(check({ ...example, result: both(mine, copy) })).toEqual([]);
    expect(refused({ ...example, result: mine })).toEqual(['Crow']);
  });
  it('drops only the slide that the choice names', () => {
    // Each side gave another slide the same new name.
    const mine = rename('goose');
    const theirs: Change = (p) => {
      lessons(p)[0].slides[1].filepath = 'birds/goose.md';
      p.files['birds/goose.md'] = '# Duck\n';
      delete p.files['birds/duck.md'];
    };
    const place = { mine: at('Swan', '', 'goose') };
    const choices = [
      asked('slide', 'mine', { ...place, theirs: at('Duck', '', 'goose') }),
    ];
    const example = { mine, theirs, choices };
    expect(check({ ...example, result: mine })).toEqual([]);
    const without = both(mine, (p) => lessons(p)[0].slides.pop());
    expect(refused({ ...example, result: without })).toEqual(['Duck']);
  });
  it('refuses names that some disks keep as one', () => {
    const mine = crow('birds/crow.md', 'one');
    const theirs = crow('birds/Crow.md', 'two');
    expect(refused({ mine, theirs, result: both(mine, theirs) })).toEqual([
      'birds/crow.md',
      'birds/Crow.md',
    ]);
    // An author who already has both names keeps them.
    const pair = both(mine, theirs);
    expect(check({ mine: pair, result: pair })).toEqual([]);
  });
  it('refuses a file in the place of a folder', () => {
    const mine: Change = ({ files }) => (files['Extra'] = 'file');
    const theirs: Change = ({ files }) => (files['extra/a.txt'] = 'in it');
    expect(refused({ mine, theirs, result: both(mine, theirs) })).toEqual([
      'extra/a.txt',
      'Extra',
    ]);
  });
});

describe('the course file', () => {
  const set =
    (values: Values): Change =>
    ({ course }) =>
      Object.assign(course, values);
  const theme = (values: Values) => set({ courseTheme: values });
  it('compares unknown and nested values', () => {
    const mine = theme({ padding: 'wide', width: 'full' });
    const theirs = both(
      theme({ padding: 'none', width: 'full', extra: [1] }),
      (p) => (lessons(p)[0].slides[0].unknown = { deep: true }),
    );
    const result = both(
      theirs,
      theme({ padding: 'wide', width: 'full', extra: [1] }),
    );
    expect(check({ mine, theirs, result })).toEqual([]);
    expect(refused({ mine, theirs, result: mine })).toEqual(['Birds', 'Swan']);
    expect(check({ mine, theirs, result: theirs })).toMatchObject([
      { message: expect.stringContaining('courseTheme / padding') },
    ]);
  });
  it('refuses a removed value that comes back and a value from nowhere', () => {
    const mine: Change = ({ course }) => delete course.courseTheme;
    expect(refused({ mine })).toEqual(['Birds']);
    expect(refused({ result: set({ author: 'Robin' }) })).toEqual(['Birds']);
  });
  it('keeps all digits of long numbers', () => {
    const mine = set({ serial: 12345678901234567890n });
    const result = set({ serial: 12345678901234567168n });
    expect(refused({ mine, result })).toEqual(['Birds']);
  });
  it('takes only the newer app version, and only of two that it can read', () => {
    const v = (rc5Version: unknown) => set({ rc5Version });
    const [older, newer] = [v('0.9.0'), v('0.28.0')];
    for (const [mine, theirs] of [
      [older, newer],
      [newer, older],
    ]) {
      expect(check({ mine, theirs, result: newer })).toEqual([]);
      expect(refused({ mine, theirs, result: older })).toEqual(['Birds']);
      expect(refused({ mine, theirs, result: v('1.0.0') })).toEqual(['Birds']);
    }
    const unread = { mine: newer, theirs: v('next') };
    for (const result of [newer, v('next')])
      expect(refused({ ...unread, result })).toEqual(['Birds']);
  });
  it('takes the choice about exactly this value', () => {
    const mine = set({ author: 'Robin', site: 'a' });
    const theirs = set({ author: 'Jay', site: 'b' });
    const place = { kind: 'course' as const, path: coursePath, title: 'Birds' };
    const item = (key: string, one: string, two: string, choice: Choice) =>
      asked(
        'field',
        choice,
        {
          mine: { ...place, size: 1, text: JSON.stringify(one) },
          theirs: { ...place, size: 1, text: JSON.stringify(two) },
        },
        'Birds / ' + key,
      );
    const author = item('author', 'Robin', 'Jay', 'theirs');
    const site = item('site', 'a', 'b', 'mine');
    const result = set({ author: 'Jay', site: 'a' });
    const example = { mine, theirs, result };
    expect(check({ ...example, choices: [author, site] })).toEqual([]);
    expect(check({ ...example, choices: [author] })).toMatchObject([
      { message: expect.stringContaining('value: site.') },
    ]);
    expect(
      refused({ ...example, result: mine, choices: [author, site] }),
    ).toEqual(['Birds']);
  });
  it('takes the choice about the whole course file, but not for its slides', () => {
    const edit = write('swan', '# Theirs\n');
    const theirs = both(set({ author: 'Jay' }), edit);
    const place = { kind: 'file' as const, path: coursePath, size: 1 };
    const file = { ...place, title: coursePath };
    const choices = [asked('file', 'mine', { mine: file, theirs: file })];
    const example = { mine: set({ author: 'Robin' }), theirs, choices };
    const result = both(example.mine, edit);
    expect(check({ ...example, result })).toEqual([]);
    expect(refused({ ...example, result: example.mine })).toEqual(['Swan']);
  });
  it('refuses a result that is no course', () => {
    const result: Change = ({ files }) => (files[coursePath] = 'blocks: [');
    expect(refused({ result })).toContain(coursePath);
  });
  it('compares bytes when a version is no course', () => {
    const mine: Change = ({ files }) => (files[coursePath] = 'blocks: [');
    expect(check({ mine, result: mine })).toEqual([]);
    expect(refused({ mine })).toEqual([coursePath]);
  });
  it('takes the course file that the author chose when one is no course', () => {
    const mine: Change = ({ files }) => (files[coursePath] = 'blocks: [');
    const theirs = set({ author: 'Robin' });
    const file = {
      ...at('RC5.yaml'),
      kind: 'course' as const,
      path: coursePath,
    };
    const choices = [asked('file', 'mine', { mine: file, theirs: file })];
    expect(check({ mine, theirs, choices, result: mine })).toEqual([]);
    expect(refused({ mine, theirs, result: mine })).toEqual([coursePath]);
  });
});

describe('quizzes', () => {
  const text = (...args: Parameters<typeof quiz>) =>
    write('quiz', quiz(...args));
  const places = { base: at('Quiz'), mine: at('Quiz'), theirs: at('Quiz') };
  const mine = text('one mine', 'two', 'quiz', 'Mine');
  const theirs = text('one theirs', 'two theirs');
  it('refuses a quiz with one question doubled and one gone', () => {
    // One side swapped the questions, and the other one edited the first.
    const example = { mine: text('two', 'one'), theirs: text('new', 'two') };
    const result = text('two', 'two');
    expect(refused({ ...example, result })).toEqual(['Quiz']);
    for (const choice of ['mine', 'theirs', 'both'] as const) {
      const choices = [asked('slide', choice, places, 'Quiz')];
      expect(refused({ ...example, result, choices })).toEqual(['Quiz']);
    }
  });
  it('refuses a quiz with parts of both sides', () => {
    const example = { mine: text('one mine', 'two'), theirs: text('one', 'b') };
    const result = text('one mine', 'b');
    expect(refused({ ...example, result })).toEqual(['Quiz']);
    const choices = [asked('slide', 'mine', places, 'Quiz')];
    expect(refused({ ...example, result, choices })).toEqual(['Quiz']);
    expect(check({ ...example, result: example.mine, choices })).toEqual([]);
  });
  const copy =
    (words: string): Change =>
    (p) => {
      lessons(p)[1].slides.push({
        slideTitle: 'Quiz (2)',
        filepath: 'birds/quiz-2.md',
      });
      p.files['birds/quiz-2.md'] = words;
    };
  const keepBoth = [asked('slide', 'both', places, 'Quiz')];
  it('needs a copy with a new quiz id and nothing else', () => {
    const result = (words: string) =>
      refused({
        ...{ mine, theirs, choices: keepBoth },
        result: both(mine, copy(words)),
      });
    expect(result(quiz('one theirs', 'two theirs', 'quiz-2'))).toEqual([]);
    expect(result(quiz('one theirs', 'two theirs'))).toEqual(['Quiz']);
    expect(result(quiz('one theirs', 'two', 'quiz-2'))).toContain('Quiz');
    expect(refused({ mine, theirs, choices: keepBoth, result: mine })).toEqual([
      'Quiz',
    ]);
  });
  it('refuses a copy whose new id belongs to another quiz', () => {
    const owl = write('owl', quiz('a', 'b', 'quiz-2'));
    const result = both(
      ...[owl, mine, copy(quiz('one theirs', 'two theirs', 'quiz-2'))],
    );
    expect(
      refused({
        base: owl,
        mine: both(owl, mine),
        theirs: both(owl, theirs),
        choices: keepBoth,
        result,
      }),
    ).toContain('Quiz');
  });
  it('knows a quiz with a new name and new questions by its id', () => {
    const exam: Change = (p) => {
      const found = lessons(p)[1].slides[1];
      Object.assign(found, { slideTitle: 'Exam', filepath: 'birds/exam.md' });
      delete p.files['birds/quiz.md'];
      p.files['birds/exam.md'] = quiz('new', 'two');
    };
    expect(check({ mine: exam, result: exam })).toEqual([]);
    // The other side changed the same quiz, so one of the two texts would be lost.
    expect(refused({ mine: exam, theirs, result: exam })).toEqual(['Quiz']);
  });
  it('refuses a new quiz id that no copy needs', () => {
    const result = text('one theirs', 'two theirs', 'quiz-2');
    expect(refused({ theirs, result })).toContain('Quiz');
  });
});

describe('questions about a lesson', () => {
  const picture =
    (path: string, value: number): Change =>
    ({ files }) => {
      files[path] = Uint8Array.of(value);
    };
  const base = picture('birds/water/lake.png', 1);
  // Mine gives the lesson a new folder, and theirs changes a slide and a picture in it.
  const mine: Change = (p) => {
    lessons(p)[0].dirPath = 'birds/lake';
    rename(p, 'birds/water/lake.png', 'birds/lake/lake.png');
  };
  const theirs = both(
    write('swan', '# Theirs\n'),
    picture('birds/water/lake.png', 2),
  );
  const slides = ['birds/swan.md', 'birds/duck.md'];
  const water = (choice: Choice, named = slides) =>
    askedLesson(choice, ['birds/lake', ...slides], ['birds/water', ...named]);
  const example = {
    base,
    mine: both(base, mine),
    theirs: both(base, theirs),
  };
  it('takes the lesson of the chosen side as a whole', () => {
    for (const choice of ['mine', 'theirs'] as const) {
      const choices = [water(choice)];
      const result = example[choice];
      const others = example[choice === 'mine' ? 'theirs' : 'mine'];
      expect(check({ ...example, choices, result })).toEqual([]);
      expect(refused({ ...example, choices, result: others })).toContain(
        'Swan',
      );
      expect(refused({ ...example, result })).toContain(
        choice === 'mine' ? 'Swan' : 'Water',
      );
    }
  });
  it('does not take it for a slide that it does not name', () => {
    const choices = [water('mine', ['birds/duck.md'])];
    expect(refused({ ...example, choices, result: example.mine })).toEqual([
      'Swan',
    ]);
  });
  it('covers a lesson that one side removed', () => {
    const remove: Change = (p) => {
      lessons(p).shift();
      for (const path of slides) delete p.files[path];
    };
    const edit = write('swan', '# Theirs\n');
    const removed = { mine: remove, theirs: edit };
    const choose = (choice: Choice) => [
      askedLesson(choice, [], ['birds/water', ...slides]),
    ];
    const kept = { choices: choose('theirs'), result: edit };
    const gone = { choices: choose('mine'), result: remove };
    expect(check({ ...removed, ...kept })).toEqual([]);
    expect(check({ ...removed, ...gone })).toEqual([]);
    expect(refused({ ...removed, result: remove })).toEqual(['Swan']);
    const empty: Change = (p) => (lessons(p)[0].slides = []);
    expect(refused({ ...removed, ...kept, result: empty })).toEqual([
      'Swan',
      'Duck',
    ]);
  });
  it('keeps the edit of a slide that left a removed lesson', () => {
    const edit = write('swan', '# Mine\n');
    const move: Change = (p) => {
      const [gone] = lessons(p).splice(0, 1);
      lessons(p)[0].slides.push(gone.slides[0]);
      delete p.files['birds/duck.md'];
    };
    const moved = { mine: edit, theirs: move };
    const woods = ['birds/woods', 'birds/owl.md', 'birds/quiz.md'];
    const choose = (choice: Choice) => [
      askedLesson(
        choice,
        ['birds/water', ...slides, ...woods],
        [...woods, 'birds/swan.md'],
      ),
    ];
    expect(refused({ ...moved, result: move })).toEqual(['Swan']);
    const [keep, leave] = [choose('mine'), choose('theirs')];
    expect(check({ ...moved, choices: leave, result: move })).toEqual([]);
    expect(check({ ...moved, choices: keep, result: edit })).toEqual([]);
    expect(refused({ ...moved, choices: keep, result: move })).toContain(
      'Swan',
    );
    // The lesson was kept, so it is not left empty while its slide is elsewhere.
    const empty: Change = (p) => {
      edit?.(p);
      const [first, second] = lessons(p);
      second.slides.push(...first.slides.splice(0, 2));
    };
    expect(refused({ ...moved, choices: keep, result: empty })).toEqual([
      'Swan',
      'Duck',
    ]);
  });
  const copyOf =
    (folder: string, names = ['swan', 'duck']): Change =>
    (p) => {
      const copy = lesson('Water (2)');
      copy.dirPath = folder;
      copy.slides = names.map((name) => ({
        slideTitle: name === 'swan' ? 'Swan' : 'Duck',
        filepath: `birds/${name}-2.md`,
      }));
      lessons(p).splice(1, 0, copy);
      p.files['birds/swan-2.md'] = '# Theirs\n';
      p.files['birds/duck-2.md'] = '# Duck\n';
    };
  it('keeps both as two lessons with all slides and pictures', () => {
    const keep = (...changes: Change[]) =>
      refused({
        ...{ ...example, choices: [water('both')] },
        result: both(base, mine, ...changes),
      });
    const lake = picture('birds/water-2/lake.png', 2);
    expect(keep(copyOf('birds/water-2'), lake)).toEqual([]);
    expect(keep(copyOf('birds/water-2'))).toEqual(['birds/water/lake.png']);
    expect(keep(copyOf('birds/water-2', ['swan']), lake)).toEqual(['Duck']);
    expect(keep(copyOf('birds/lake'), lake)).toContain('Water');
    expect(keep()).toContain('Swan');
  });
  it('lets a copy lose its kept id only when another lesson has that id', () => {
    const named =
      (at: number, keptId: string | null): Change =>
      (p) => {
        lessons(p)[at].keptId = keptId;
      };
    // The copy has no line in the result.
    const keep = (id: string | null, change?: Change) =>
      refused({
        ...{ base, mine: both(example.mine, change) },
        theirs: both(example.theirs, named(0, id)),
        choices: [water('both')],
        result: both(
          ...[base, mine, change, copyOf('birds/water-2')],
          picture('birds/water-2/lake.png', 2),
        ),
      });
    // The first lesson of the result has the id by its name, or by a line of its own.
    expect(keep('first/water')).toEqual([]);
    expect(keep('first/old', named(0, 'first/old'))).toEqual([]);
    expect(keep('first/old')).toEqual(['Water']);
    // A line without a value gives no id.
    expect(keep(null)).toEqual([]);
    expect(keep('')).toEqual([]);
  });
});

it('counts only the empty values that the app adds as missing', () => {
  const values =
    (inLesson: Values, inSlide: Values = {}): Change =>
    (p) =>
      listed(p).forEach((l) => {
        Object.assign(l, inLesson);
        l.slides.forEach((s) => Object.assign(s, inSlide));
      });
  const lost = (mine: Change) => refused({ mine }).length;
  expect(lost(values({ ksats: [], teamSSOEnabled: false }))).toBe(0);
  expect(lost(values({}, { content: '' }))).toBe(0);
  for (const value of [{ ksats: [1] }, { teamSSOEnabled: true }])
    expect(lost(values(value))).toBeGreaterThan(0);
  for (const value of [{ content: '' }, { ksats: '' }, { description: '' }])
    expect(lost(values(value))).toBeGreaterThan(0);
  expect(lost(values({}, { content: 'text' }))).toBeGreaterThan(0);
  expect(lost(values({}, { ksats: [] }))).toBeGreaterThan(0);
});

describe('what a course can hide', () => {
  const tagged =
    (value: string): Change =>
    ({ course, files }) => {
      files[coursePath] = `${YAML.stringify(course)}due: ${value}\n`;
    };
  it.each(['!!timestamp 2026-01-0#', '!!set {a#}', '!!omap [a: #]'])(
    'compares the bytes of a course with %s in it',
    (value) => {
      const [base, mine] = ['1', '2'].map((n) => tagged(value.replace('#', n)));
      expect(refused({ base, mine, theirs: base, result: base })).toEqual([
        coursePath,
      ]);
      expect(check({ base, mine, theirs: base, result: mine })).toEqual([]);
    },
  );
  it('does not take a new course for a removed one', () => {
    const at =
      (folder?: string): Change =>
      ({ files }) => {
        if (!folder) return;
        const added = lesson('Water', slide('Swan'));
        added.dirPath = folder + '/water';
        added.slides[0].filepath = `${folder}/one.md`;
        const blocks = [{ blockName: 'First', aus: [added] }];
        files[`${folder}/RC5.yaml`] = YAML.stringify({
          ...{ courseTitle: folder, blocks },
        });
        files[`${folder}/one.md`] = '# New\n';
      };
    const theirs = at('new');
    const example = { base: at('sample'), theirs };
    expect(check({ ...example, result: theirs })).toEqual([]);
    expect(refused(example)).toContain('Swan');
    const result = both(theirs, at('my'));
    expect(check({ ...example, mine: at('my'), result })).toEqual([]);
    expect(refused({ ...example, mine: at('my'), result: theirs })).toContain(
      'my',
    );
  });
  it('knows a copy by its whole title', () => {
    const title =
      (name: string): Change =>
      (p) => {
        lessons(p)[0].slides[0].slideTitle = name;
      };
    const copy =
      (name: string): Change =>
      (p) => {
        const filepath = 'birds/swan-2.md';
        lessons(p)[0].slides.splice(1, 0, { slideTitle: name, filepath });
        p.files[filepath] = '# Theirs\n';
      };
    const base = title('Swan (2024)');
    const mine = both(base, write('swan', '# Mine\n'));
    const place = at('Swan (2024)', undefined, 'swan');
    const example = {
      ...{ base, mine, theirs: both(base, write('swan', '# Theirs\n')) },
      choices: [asked('slide', 'both', { mine: place, theirs: place })],
    };
    const kept = both(mine, copy('Swan (2024) (2)'));
    expect(check({ ...example, result: kept })).toEqual([]);
    const lost = both(mine, copy('Swan (2)'));
    expect(refused({ ...example, result: lost })).toEqual(['Swan (2024)']);
  });
  it('does not count a file of another lesson to the one around it', () => {
    const base: Change = (p) => {
      lessons(p)[1].dirPath = 'birds/water/woods';
    };
    const mine: Change = both(base, ({ files }) => {
      files['birds/water/woods/new.png'] = Uint8Array.of(1);
    });
    const theirs = both(base, (p) => {
      lessons(p).shift();
      for (const name of ['swan', 'duck']) delete p.files[`birds/${name}.md`];
    });
    const covered = ['birds/water', 'birds/swan.md', 'birds/duck.md'];
    const choices = [askedLesson('theirs', covered, [])];
    const example = { base, mine, theirs, choices };
    expect(refused({ ...example, result: theirs })).toEqual([
      'birds/water/woods/new.png',
    ]);
  });
  it('does not count a course further down to the lesson around it', () => {
    const folder = 'birds/water/deep';
    const deep =
      (text: string, picture: number): Change =>
      ({ files }) => {
        const inside = lesson('Low', slide('Deep'));
        inside.dirPath = folder + '/low';
        inside.slides[0].filepath = folder + '/low/deep.md';
        const blocks = [{ blockName: 'First', aus: [inside] }];
        files[folder + '/RC5.yaml'] = YAML.stringify({ blocks });
        files[folder + '/low/deep.md'] = text;
        files[folder + '/low/pic.png'] = Uint8Array.of(picture);
      };
    const remove: Change = (p) => {
      lessons(p).shift();
      for (const name of ['swan', 'duck']) delete p.files[`birds/${name}.md`];
    };
    const [base, mine] = [deep('# Low\n', 1), deep('# Edit\n', 2)];
    const theirs = both(base, remove);
    const names = ['low/deep.md', 'low/pic.png', 'RC5.yaml'];
    const covered = [
      ...['birds/water', 'birds/swan.md', 'birds/duck.md'],
      ...names.map((name) => `${folder}/${name}`),
    ];
    const choices = [askedLesson('theirs', covered, [])];
    const example = { base, mine, theirs, choices };
    expect(refused({ ...example, result: theirs })).toEqual([
      'Deep',
      folder + '/low/pic.png',
    ]);
    expect(check({ ...example, result: both(mine, remove) })).toEqual([]);
  });
  it('keeps a slide that both have when its text got the file of another one', () => {
    const mine: Change = (p) => {
      p.files['birds/swan.md'] = p.files['birds/duck.md'];
      lessons(p)[0].slides.pop();
      delete p.files['birds/duck.md'];
    };
    const theirs = write('swan', '# Theirs\n');
    const example = {
      mine,
      theirs,
      choices: [asked('slide', 'theirs', three)],
    };
    const lost = both(mine, theirs);
    expect(refused({ ...example, result: lost })).toEqual(['Swan']);
    expect(
      check({
        ...example,
        choices: [asked('slide', 'mine', three)],
        result: mine,
      }),
    ).toEqual([]);
    // With the sides exchanged it is the same.
    const swapped = { mine: theirs, theirs: mine, result: lost };
    expect(
      refused({ ...swapped, choices: [asked('slide', 'mine', three)] }),
    ).toEqual(['Swan']);
  });
});

/** Gives the same numbers for the same seed. */
function numbers(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}
type Draw = ReturnType<typeof numbers>;
const oneOf = <T>(list: T[], pick: Draw): T | undefined =>
  list.length > 0 ? list[pick(list.length)] : undefined;
const titles = ['Crow', 'crow', 'Rook', 'Swan', 'Jay'];
/** The app gives every first slide the same title, and so on. */
const defaults = ['Slide 1', 'Slide 1', 'Slide 2', 'Slide 1 (2)', 'Swan'];
const anyTitle = (p: Project, pick: Draw) => (p.titles ?? titles)[pick(5)];
const words = ['# Slide\n', '# One\n', '# Two\n', '# Swan\n'];
const listed = (p: Project) => p.course.blocks.flatMap((b) => b.aus);
const holders = (p: Project) => listed(p).filter((l) => l.slides.length > 0);
/** Picks a slide and takes it out of its lesson. */
function take(p: Project, pick: Draw) {
  const from = oneOf(holders(p), pick);
  return from?.slides.splice(pick(from.slides.length), 1)[0];
}
function insert<T>(list: T[] | undefined, value: T | undefined, pick: Draw) {
  if (list && value) list.splice(pick(list.length + 1), 0, value);
}
function rename(p: Project, from: string, to: string) {
  if (to in p.files || !(from in p.files)) return false;
  p.files[to] = p.files[from];
  return delete p.files[from];
}
const anySlide = (p: Project, pick: Draw) =>
  oneOf(
    listed(p).flatMap((l) => l.slides),
    pick,
  );
const pictures = ({ files }: Project) =>
  Object.keys(files).filter((path) => /\.(png|txt)$/i.test(path));

/** Text files that no course lists. */
const looseTexts = (p: Project) => {
  const slides = listed(p).flatMap((l) => l.slides);
  return Object.keys(p.files).filter(
    (path) =>
      /^birds\/.*\.md$/.test(path) &&
      !path.startsWith(p.lower + '/') &&
      slides.every((s) => s.filepath !== path),
  );
};

/** Adds a second course with one slide, which has the title that every first slide gets. */
function addCourse({ files }: Project, folder: string, text = '# First\n') {
  const start = lesson('Start', slide('Slide 1'));
  start.dirPath = folder + '/start';
  start.slides[0].filepath = folder + '/start/slide-1.md';
  files[folder + '/RC5.yaml'] = YAML.stringify({
    ...{ courseTitle: folder, blocks: [{ blockName: 'First', aus: [start] }] },
  });
  files[start.slides[0].filepath] = text;
}
function removeFolder({ files }: Project, folder: string, except = '\0') {
  for (const path of Object.keys(files))
    if (path.startsWith(folder) && !path.startsWith(except)) delete files[path];
}

const edits: Record<string, (p: Project, pick: Draw) => void> = {
  'set tagged value'(p, pick) {
    p.course.due = [
      '!!timestamp 2026-01-01',
      '!!timestamp 2027-01-01',
      '!!set {a}',
    ][pick(3)];
  },
  'save old course'(p) {
    for (const au of listed(p)) {
      au.ksats ??= [];
      au.teamSSOEnabled ??= false;
      for (const item of au.slides) item.content ??= '';
    }
  },
  'reuse slide name'(p, pick) {
    const gone = take(p, pick);
    const found = anySlide(p, pick);
    if (!gone || !found || !(found.filepath in p.files)) return;
    delete p.files[gone.filepath];
    rename(p, found.filepath, gone.filepath);
    found.filepath = gone.filepath;
  },
  'add lesson with slide'(p, pick) {
    const added = lesson('Sea', slide(anyTitle(p, pick)));
    if (listed(p).some((l) => l.dirPath === added.dirPath)) return;
    added.slides[0].filepath = `birds/sea/${['one', 'two'][pick(2)]}.md`;
    p.files[added.slides[0].filepath] ??= `# Sea ${pick(9)}\n`;
    insert(oneOf(p.course.blocks, pick)?.aus, added, pick);
  },
  'replace block'(p, pick) {
    edits['remove block'](p, pick);
    if (pick(2)) p.course.blocks.push({ blockName: 'Third', aus: [] });
    edits['add lesson with slide'](p, pick);
  },
  'change lower course'(p, pick) {
    const text = p.files[p.lower + '/RC5.yaml'];
    if (typeof text !== 'string') return;
    if (pick(2)) p.files[p.lower + '/start/slide-1.md'] = `# Low ${pick(9)}\n`;
    if (pick(2)) p.files[p.lower + '/start/pic.png'] = Uint8Array.of(pick(9));
    if (pick(2))
      p.files[p.lower + '/RC5.yaml'] = YAML.stringify({
        ...{ ...YAML.parse(text), author: pick(3) },
      });
  },
  'remove lower course': (p) => removeFolder(p, p.lower + '/'),
  'remove upper course'(p) {
    p.isGone = true;
    removeFolder(p, 'birds/', p.lower + '/');
  },
  'remove sample course': (p) => removeFolder(p, 'sample/'),
  'replace sample course'(p, pick) {
    removeFolder(p, 'sample/');
    addCourse(p, ['new', 'my'][pick(2)], ['# First\n', '# New\n'][pick(2)]);
  },
  'add slide'(p, pick) {
    const added = slide(anyTitle(p, pick));
    added.filepath = `birds/${added.slideTitle}.md`;
    if (added.filepath in p.files) return;
    insert(oneOf(listed(p), pick)?.slides, added, pick);
    p.files[added.filepath] = words[pick(4)];
  },
  'change slide'(p, pick) {
    const path = anySlide(p, pick)?.filepath;
    if (path) p.files[path] = words[pick(4)] + pick(3);
  },
  'change question'(p, pick) {
    if ('birds/quiz.md' in p.files)
      p.files['birds/quiz.md'] = quiz(
        ...[['one', 'uno', 'eins'][pick(3)], ['two', 'dos'][pick(2)], 'quiz'],
        ...[['Test', 'Exam'][pick(2)]],
      );
  },
  'remove slide'(p, pick) {
    const gone = take(p, pick);
    if (gone) delete p.files[gone.filepath];
  },
  'unlist slide': (p, pick) => take(p, pick),
  'retitle slide'(p, pick) {
    const found = anySlide(p, pick);
    if (found) found.slideTitle = anyTitle(p, pick);
  },
  'rename slide'(p, pick) {
    const found = anySlide(p, pick);
    const path = `birds/${anyTitle(p, pick)}.md`;
    if (found && rename(p, found.filepath, path)) found.filepath = path;
  },
  'move slide'(p, pick) {
    const moved = take(p, pick);
    insert(oneOf(listed(p), pick)?.slides, moved, pick);
  },
  'set slide value'(p, pick) {
    const found = anySlide(p, pick);
    if (found) found.unknown = pick(3);
  },
  'add lesson'(p, pick) {
    const added = lesson(['Sea', 'sea', 'Hills'][pick(3)]);
    if (!listed(p).some((l) => l.dirPath === added.dirPath))
      insert(oneOf(p.course.blocks, pick)?.aus, added, pick);
  },
  'remove lesson'(p, pick) {
    const block = oneOf(p.course.blocks, pick);
    const [gone] = block?.aus.splice(pick(block.aus.length || 1), 1) ?? [];
    gone?.slides.forEach(({ filepath }) => delete p.files[filepath]);
  },
  'remove two lessons'(p, pick) {
    edits['remove lesson'](p, pick);
    edits['remove lesson'](p, pick);
  },
  'retitle lesson'(p, pick) {
    const found = oneOf(listed(p), pick);
    if (found) found.auName = ['Lake', 'Sea', 'Hills'][pick(3)];
  },
  'rename lesson folder'(p, pick) {
    const found = oneOf(listed(p), pick);
    const dirPath = ['birds/lake', 'birds/sea'][pick(2)];
    if (!found || listed(p).some((l) => l.dirPath === dirPath)) return;
    found.dirPath = dirPath;
    for (const item of found.slides) {
      const path = `${dirPath}/${item.filepath.split('/').pop()}`;
      if (rename(p, item.filepath, path)) item.filepath = path;
    }
  },
  'move lesson'(p, pick) {
    const from = oneOf(p.course.blocks, pick);
    const [moved] = from?.aus.splice(pick(from.aus.length || 1), 1) ?? [];
    insert(oneOf(p.course.blocks, pick)?.aus, moved, pick);
  },
  'set lesson value'(p, pick) {
    const found = oneOf(listed(p), pick);
    if (found) found.moveOn = ['Passed', 'Completed'][pick(2)];
  },
  'retitle block'(p, pick) {
    const found = oneOf(p.course.blocks, pick);
    if (found) found.blockName = ['Part', 'Start'][pick(2)];
  },
  'add block'(p, pick) {
    const blockName = ['Part', 'Third'][pick(2)];
    if (!p.course.blocks.some((b) => b.blockName === blockName))
      insert(p.course.blocks, { blockName, aus: [] }, pick);
  },
  'remove block'(p, pick) {
    const { blocks } = p.course;
    const [gone] = blocks.splice(pick(blocks.length || 1), 1);
    for (const { slides } of gone?.aus ?? [])
      for (const { filepath } of slides) delete p.files[filepath];
  },
  'set lesson objectives'(p, pick) {
    const found = oneOf(listed(p), pick);
    if (found) found.ksats = [pick(3)];
  },
  'set course value'(p, pick) {
    p.course[['courseTitle', 'author', 'unknown'][pick(3)]] = ['a', 'b'][
      pick(2)
    ];
  },
  'set theme value'(p, pick) {
    const theme = { ...(p.course.courseTheme as Values) };
    theme[['padding', 'width', 'extra'][pick(3)]] = ['a', [1], [1, 2]][pick(3)];
    p.course.courseTheme = theme;
  },
  'set build time'(p, pick) {
    p.course.buildTime = `2020-01-01T00:00:0${pick(9)}Z`;
  },
  'set app version'(p, pick) {
    p.course.rc5Version = ['0.9.0', '0.27.1', '0.28.0', 'next'][pick(4)];
  },
  'add file'(p, pick) {
    const names = [
      'pond.png',
      'Pond.png',
      'crow.md',
      'Rook.md',
      'Night',
      'Sea',
    ];
    const name = names[pick(6)];
    p.files['birds/' + name] ??= Uint8Array.of(255, pick(3));
  },
  'add file to lesson'(p, pick) {
    const folder = oneOf(listed(p), pick)?.dirPath;
    const name = ['pic.png', 'Pic.png', 'pic'][pick(3)];
    if (folder) p.files[`${folder}/${name}`] ??= Uint8Array.of(253, pick(3));
  },
  'add slide to folder'(p, pick) {
    const target = oneOf(listed(p), pick);
    const filepath = `${target?.dirPath}/one.md`;
    if (!target || p.files[filepath]) return;
    p.files[filepath] = words[pick(4)];
    insert(target.slides, { slideTitle: anyTitle(p, pick), filepath }, pick);
  },
  'list file'(p, pick) {
    const filepath = oneOf(looseTexts(p), pick);
    if (filepath)
      insert(
        oneOf(listed(p), pick)?.slides,
        { slideTitle: anyTitle(p, pick), filepath },
        pick,
      );
  },
  'change loose text'(p, pick) {
    const path = oneOf(looseTexts(p), pick);
    if (path) p.files[path] = words[pick(4)];
  },
  'lose slide file'(p, pick) {
    if (pick(3) === 0) delete p.files[anySlide(p, pick)?.filepath ?? ''];
  },
  'break course file'(p, pick) {
    if (pick(3) === 0) p.files[coursePath] = `blocks: [${pick(2)}`;
  },
  'change file'(p, pick) {
    const path = oneOf(pictures(p), pick);
    if (path) p.files[path] = Uint8Array.of(254, pick(3));
  },
  'remove file'(p, pick) {
    delete p.files[oneOf(pictures(p), pick) ?? ''];
  },
  'rename file'(p, pick) {
    const path = oneOf(pictures(p), pick);
    if (path) rename(p, path, ['birds/pond.png', 'birds/Lake.png'][pick(2)]);
  },
};

interface Edit {
  name: string;
  seed: number;
}
interface Example {
  mine: Edit[];
  theirs: Edit[];
  choices: number;
  /** The second course is below the folder of a lesson. */
  isBelow: boolean;
  hasDefaults: boolean;
}
const meetings = [
  ['set tagged value', 'set tagged value'],
  ['save old course', 'change slide'],
  ['set lesson objectives', 'save old course'],
  ['replace block', 'add lesson with slide'],
  ['add lesson with slide', 'replace block'],
  ['reuse slide name', 'change slide'],
  ['change slide', 'reuse slide name'],
  ['reuse slide name', 'reuse slide name'],
  ['remove upper course', 'change lower course'],
  ['change lower course', 'remove upper course'],
  ['replace sample course', 'remove sample course'],
  ['replace sample course', 'replace sample course'],
  ['remove two lessons', 'remove two lessons'],
  ['add lesson with slide', 'remove two lessons'],
  ['change lower course', 'remove lesson'],
  ['rename lesson folder', 'change lower course'],
];
function example(seed: number): Example {
  const pick = numbers(seed);
  const some = () =>
    Array.from({ length: 1 + pick(3) }, () => ({
      name: Object.keys(edits)[pick(Object.keys(edits).length)],
      seed: pick(2 ** 31),
    }));
  const random = {
    ...{ mine: some(), theirs: some(), choices: pick(2 ** 31) },
    ...{ isBelow: pick(3) === 0, hasDefaults: pick(3) === 0 },
  };
  // Two authors rarely meet in one place by chance.
  const meeting = oneOf(meetings, pick);
  if (meeting && pick(5) === 0)
    [random.mine, random.theirs].forEach((side, i) =>
      side.push({ name: meeting[i], seed: pick(2 ** 31) }),
    );
  if (pick(10) === 0)
    for (const side of [random.mine, random.theirs])
      side.push({ name: 'change question', seed: pick(2 ** 31) });
  return random;
}
const start: Change = ({ course }) =>
  course.blocks.push({ blockName: 'Second', aus: [lesson('Night')] });
const lowerIn = (isBelow: boolean) =>
  isBelow ? 'birds/water/sub' : 'birds/sub';
const edited = ({ isBelow, hasDefaults }: Example, list: Edit[]) =>
  snapshot(
    birds((p) => {
      start(p);
      p.files['birds/draft.md'] = '# Draft\n';
      p.lower = lowerIn(isBelow);
      if (hasDefaults) {
        p.titles = defaults;
        for (const { slides } of listed(p))
          slides.forEach((s, i) => (s.slideTitle = `Slide ${i + 1}`));
      }
      addCourse(p, p.lower, '# Low\n');
      addCourse(p, 'sample');
      for (const { name, seed } of list) edits[name](p, numbers(seed));
    }),
  );

const opposite = (choice: Choice): Choice =>
  choice === 'both' ? choice : choice === 'mine' ? 'theirs' : 'mine';
const turn = (item: AnsweredItem): AnsweredItem => ({
  ...{ ...item, mine: item.theirs, theirs: item.mine },
  ...(item.covers && {
    covers: { mine: item.covers.theirs, theirs: item.covers.mine },
  }),
  choice: opposite(item.choice),
});

const filesOf = (random: Example) => ({
  base: edited(random, []),
  mine: edited(random, random.mine),
  theirs: edited(random, random.theirs),
});

/** Reviews two versions with random answers. */
function run(
  { base, mine: one, theirs: two }: Sources['files'],
  choices: number,
  swapped = false,
) {
  const files = {
    base,
    mine: swapped ? two : one,
    theirs: swapped ? one : two,
  };
  // Equal names of both commits give an item the same id when the sides are swapped.
  const input = { commits: { base: 'a', mine: 'b', theirs: 'b' }, files };
  const answer = (item: ReviewItem): AnsweredItem => {
    const letters = [...item.id].reduce(
      (sum, letter) => Math.imul(sum, 31) + letter.charCodeAt(0),
      choices,
    );
    const choice = item.options[numbers(letters)(item.options.length)];
    return { ...item, choice: swapped ? opposite(choice) : choice };
  };
  // An answer can bring a new question, so the merge is asked until it has a result.
  checked.length = 0;
  let answers: AnsweredItem[] = [];
  let { items, target, refusals } = review(input, answers);
  for (let round = 0; !target && !refusals.length && round < 9; round++) {
    answers = items.map(answer);
    ({ items, target, refusals } = review(input, answers));
  }
  // Without a result, the merge itself was refused.
  const [last] = checked;
  if (!last) {
    if (refusals.length === 0) throw new Error('The merge has no result.');
    return { files, refusals };
  }
  expect(checked).toHaveLength(1);
  expect(target === null).toBe(refusals.length > 0);
  if (target) {
    // The caller writes exactly what was checked.
    const written = new Map(files.mine);
    for (const [path, bytes] of target)
      if (bytes) written.set(path, bytes);
      else written.delete(path);
    expect(String([...written])).toBe(String([...last.result]));
  }
  // A question of an earlier round can be gone, so the last ones count.
  const { result, choices: answered } = last;
  return { files, result, answers: [...answered], refusals };
}
type Run = ReturnType<typeof run>;
/** What went wrong, without the names of this example. */
const kindsOf = ({ refusals }: Run) =>
  refusals.map(({ message }) =>
    message
      .replace(/^".*" (?=was|would|could|has)/, '')
      .replace(/ Your project is.*/, ''),
  );

/** Leaves out edits as long as the same thing goes wrong. */
function smallest(from: Example, kind: string): Example {
  for (const side of ['mine', 'theirs'] as const)
    for (const [i] of from[side].entries()) {
      const less = { ...from, [side]: from[side].filter((_, n) => n !== i) };
      if (kindsOf(run(filesOf(less), less.choices)).includes(kind))
        return smallest(less, kind);
    }
  return from;
}

/** Tells whether the course file has the fault that "break course file" makes. */
const isBroken = (files?: Sources['files']['mine']) =>
  new TextDecoder().decode(files?.get(coursePath)).startsWith('blocks: [');

/** The merged project without the order that new entries get, and without paths. */
function contents({ result }: Run) {
  // The order of the values in an entry means nothing.
  const sorted = (bytes?: Uint8Array) =>
    YAML.stringify(YAML.parse(new TextDecoder().decode(bytes)), {
      sortMapEntries: true,
      aliasDuplicateObjects: false,
    });
  const line = ([path, bytes]: [string, Uint8Array]) =>
    path +
    (path !== coursePath && path.endsWith('/RC5.yaml')
      ? sorted(bytes)
      : String(bytes));
  // A course file with faults is compared as it is.
  if (isBroken(result) || !result?.has(coursePath))
    return { files: [...(result ?? [])].map(line).sort() };
  const course: Project['course'] = YAML.parse(sorted(result.get(coursePath)));
  const { blocks, ...values } = course;
  const rest = new Map(result);
  const lines = blocks.flatMap(({ aus, ...block }) => [
    JSON.stringify(block),
    ...aus.flatMap(({ slides, ...au }) => [
      JSON.stringify([block.blockName, au]),
      ...slides.map(({ filepath, ...more }) => {
        const text = String(result?.get(filepath));
        rest.delete(filepath);
        return JSON.stringify([block.blockName, au.auName, more, text]);
      }),
    ]),
  ]);
  rest.delete(coursePath);
  const files = [...rest].map(line);
  return { values, lines: lines.sort(), files: files.sort() };
}

/** Changes that lose something, whatever the result is. */
const damages: Record<string, (p: Project, pick: Draw) => unknown> = {
  'a changed byte'({ files }, pick) {
    const path = oneOf(Object.keys(files), pick) ?? '';
    // A course is compared by its values, and some bytes do not change them.
    if (path.endsWith('RC5.yaml')) return;
    const bytes = Uint8Array.from(encode(files[path]));
    const at = pick(bytes.length);
    // A copy may have any quiz id that nothing else has, so another one there is no loss.
    const isCopy = /-\d/.test(path);
    const id = (isCopy ? /"quiz(-\d+)?"/ : /"quiz-\d+"/).exec(
      new TextDecoder().decode(bytes),
    );
    if (id && at >= id.index && at < id.index + id[0].length) return;
    bytes[at] ^= 1;
    files[path] = bytes;
  },
  'a missing file': ({ files }, pick) =>
    delete files[oneOf(Object.keys(files), pick) ?? ''],
  'an unlisted slide': (p, pick) => take(p, pick),
  'a slide in another lesson'(p, pick) {
    const from = oneOf(holders(p), pick);
    const to = oneOf(
      listed(p).filter((l) => l !== from),
      pick,
    );
    if (from && to) to.slides.push(...from.slides.splice(0, 1));
  },
  'a slide listed twice'(p, pick) {
    const from = oneOf(holders(p), pick);
    if (from) from.slides.push({ ...from.slides[0] });
  },
  'a missing lesson': (p, pick) =>
    oneOf(
      p.course.blocks.filter((b) => b.aus.length > 0),
      pick,
    )?.aus.shift(),
  'a missing value': ({ course }) => delete course.courseTheme,
};
/** Damages the result once and gives the damage when the check does not see it. */
function unseen({ files, result, answers = [] }: Run, seed: number) {
  if (!result) return [];
  // A course file that is gone or has faults has no entries to damage.
  if (isBroken(result) || !result.has(coursePath)) return [];
  const read = (): Project => {
    const { [coursePath]: course, ...others } = Object.fromEntries(result);
    const text = new TextDecoder().decode(course);
    return { course: YAML.parse(text), files: others };
  };
  const name = Object.keys(damages)[seed % Object.keys(damages).length];
  const project = read();
  damages[name](project, numbers(seed));
  const damaged = snapshot(project);
  if (String([...damaged]) === String([...snapshot(read())])) return [];
  const found = checkMerge({ files, result: damaged, choices: answers });
  return found.length > 0 ? [] : [name];
}

/** Lists the slides of all courses in one version. */
function slidesIn(files: Sources['files']['mine']) {
  const read = (path: string) =>
    new TextDecoder().decode(files.get(path)).replace(/"quiz-\d+"/g, '"quiz"');
  return [...files.keys()].flatMap((name) => {
    if (!name.endsWith('RC5.yaml') || read(name).startsWith('blocks: ['))
      return [];
    const { blocks }: Project['course'] = YAML.parse(read(name));
    return blocks.flatMap(({ aus }) =>
      aus.flatMap(({ slides }) =>
        slides
          .filter(({ filepath }) => files.has(filepath))
          .map(({ slideTitle: title, filepath: path }) => ({
            ...{ title, path, text: read(path), course: name },
          })),
      ),
    );
  });
}
/** Gives the slides of one side that are gone although no answered question names them. */
function unnamed({ files, result, answers = [] }: Run) {
  if (!result) return [];
  const [base, now] = [slidesIn(files.base), slidesIn(result)];
  const holds = (list: typeof now, text: string) =>
    list.some((s) => s.text === text);
  return (['mine', 'theirs'] as const).flatMap((side) =>
    slidesIn(files[side])
      // The other side may change or remove a text that this one did not write.
      .filter(({ text }) => !holds(now, text) && !holds(base, text))
      // A side that only listed a file wrote nothing in it.
      .filter(
        ({ path }) =>
          String(files[side].get(path)) !== String(files.base.get(path)),
      )
      .filter(({ title, path, course }) => {
        const old = base.find((s) => s.path === path);
        const isNamed = answers.some(
          (item) =>
            item[side]?.path === path ||
            item.slides?.some((s) => s.path === path) ||
            // Only an edit is gone when the slide itself is still there.
            (old &&
              item.covers?.[side].includes(path) &&
              // A lesson of one course does not speak for a slide of another one.
              [item.base, item.mine, item.theirs].some(
                (place) => place?.path === course,
              ) &&
              now.some(
                (s) =>
                  s.path === path || s.title === title || s.text === old.text,
              )),
        );
        return !isNamed;
      })
      .map(({ path }) => `${side} ${path}`),
  );
}

/** Gives the new pictures of the lower course that are gone without a question about them. */
function unnamedPictures({ files, result, answers = [] }: Run, lower: string) {
  if (!result) return [];
  return (['mine', 'theirs'] as const).flatMap((side) =>
    [...files[side]]
      .filter(([path, bytes]) => {
        const [old, now] = [files.base, result].map((v) => v.get(path));
        const isEdited = String(bytes) !== String(old);
        return (
          path.startsWith(lower + '/') &&
          path.endsWith('.png') &&
          isEdited &&
          String(bytes) !== String(now) &&
          !answers.some(
            ({ kind, ...item }) =>
              (kind === 'file' && item[side]?.path === path) ||
              [item.base, item.mine, item.theirs].some(
                (place) => place?.path === lower + '/RC5.yaml',
              ),
          )
        );
      })
      .map(([path]) => `${side} ${path}`),
  );
}

const amount = Number(process.env.MERGE_CHECK_CASES ?? 250);
const first = Number(process.env.MERGE_CHECK_SEED ?? 1);

// Set MERGE_CHECK_CASES to run more cases, and MERGE_CHECK_SEED to start at another one.
it('finds every loss after random edits on both sides', () => {
  const report = new Map<
    string,
    { count: number; seed: number; example: Example }
  >();
  const asks: Record<string, number> = {};
  const missed: unknown[] = [];
  const hidden: unknown[] = [];
  const mirror: unknown[] = [];
  const differs: number[] = [];
  let [refusedCases, stopped, compared, below] = [0, 0, 0, 0];
  for (let seed = first; seed < first + amount; seed++) {
    const random = example(seed);
    const versions = filesOf(random);
    const outcome = run(versions, random.choices);
    const swapped = run(versions, random.choices, true);
    const kinds = new Set(kindsOf(outcome));
    for (const one of [outcome, swapped])
      hidden.push(
        ...[
          ...unnamed(one),
          ...unnamedPictures(one, lowerIn(random.isBelow)),
        ].map((name) => [seed, name]),
      );
    if (random.isBelow) below++;
    if (!outcome.result) stopped++;
    else if (kinds.size > 0) refusedCases++;
    else missed.push(...unseen(outcome, seed).map((name) => [seed, name]));
    for (const { kind } of outcome.answers ?? [])
      asks[kind] = (asks[kind] ?? 0) + 1;

    // A copy is always made of the other side, so "both" is left out from here.
    const { files, result, answers = [] } = outcome;
    const copies = answers.some(({ choice }) => choice === 'both');
    if (result && !copies) {
      // The check itself does not prefer a side.
      const turned = checkMerge({
        files: { base: files.base, mine: files.theirs, theirs: files.mine },
        result,
        choices: answers.map(turn),
      });
      if (turned.length > 0 !== kinds.size > 0) mirror.push(seed);
    }
    if (kinds.size > 0 !== kindsOf(swapped).length > 0) differs.push(seed);
    else if (kinds.size === 0 && !copies) {
      expect({ seed, ...contents(swapped) }).toEqual({
        seed,
        ...contents(outcome),
      });
      compared++;
    }
    for (const kind of kinds) {
      const known = report.get(kind);
      if (known) known.count++;
      else
        report.set(kind, {
          ...{ count: 1, seed, example: smallest(random, kind) },
        });
    }
  }
  if (process.env.MERGE_CHECK_CASES)
    process.stdout.write(
      JSON.stringify({
        ...{ first, amount, below, refusedCases, stopped, compared, asks },
        ...{ differs, mirror, missed, hidden, report: [...report] },
      }) + '\n',
    );
  const none: unknown[] = [];
  expect({ hidden, mirror, missed, differs }).toEqual({
    hidden: none,
    mirror: none,
    missed: none,
    differs: none,
  });
  // A refusal is a dead end for the author, so every conflict has to be a question.
  expect({ refusedCases, stopped }).toEqual({ refusedCases: 0, stopped: 0 });
}, 3_600_000);

const slug = (title: string) => title.toLowerCase().replaceAll(' ', '-');
/** Tells whether a file or folder has the name of its title, with or without a number. */
const isNamed = (path: string, folder: string, title: string) =>
  path.startsWith(`${folder}/${slug(title)}`) &&
  /^(-\d+)?(\.md)?$/.test(path.slice(`${folder}/${slug(title)}`.length));
/** Gives a path that no other file or folder has, as the save of the app does. */
function freePath({ files }: Project, folder: string, title: string, end = '') {
  const isFree = (name: string) =>
    !Object.keys(files).some((p) => p === name || p.startsWith(name + '/'));
  for (let i = 0; ; i++) {
    const name = `${folder}/${slug(title)}${i ? '-' + i : ''}${end}`;
    if (isFree(name)) return name;
  }
}
/** Names folders and files after the titles, as the save of the app does. */
function save(p: Project, pick: Draw) {
  for (const au of listed(p)) {
    const from = au.dirPath;
    if (!isNamed(from, 'birds', au.auName)) {
      au.dirPath = freePath(p, 'birds', au.auName);
      const moved = (path: string) =>
        path.startsWith(from + '/')
          ? au.dirPath + path.slice(from.length)
          : path;
      for (const path of Object.keys(p.files)) {
        const to = moved(path);
        rename(p, path, to);
        // A course that was moved along is still a course.
        if (to !== path && to.endsWith('/RC5.yaml'))
          p.files[to] = String(p.files[to]).replaceAll(
            from + '/',
            au.dirPath + '/',
          );
      }
      for (const item of au.slides) item.filepath = moved(item.filepath);
    }
    for (const item of au.slides) {
      if (isNamed(item.filepath, au.dirPath, item.slideTitle)) continue;
      const path = freePath(p, au.dirPath, item.slideTitle, '.md');
      if (rename(p, item.filepath, path)) item.filepath = path;
    }
  }
  p.course.buildTime = `2026-01-01T00:00:${10 + pick(50)}.000Z`;
}
const names = [
  'Crow',
  'Rook',
  'Jay',
  'Heron',
  'Robin',
  'Stork',
  'Tern',
  'Wren',
];
/** What an author does in one sitting. Each gives what it changed. */
const daily: Record<string, (p: Project, pick: Draw) => object | undefined> = {
  'edit a slide'(p, pick) {
    const found = anySlide(p, pick);
    if (!found) return;
    const text = `Text ${pick(1000)}`;
    const isQuiz = String(p.files[found.filepath]).includes(':::quiz');
    p.files[found.filepath] = isQuiz
      ? quiz(...((pick(2) ? [text, 'two'] : ['one', text]) as [string, string]))
      : `# ${text}\n`;
    return found;
  },
  'add a slide'(p, pick) {
    const to = oneOf(listed(p), pick);
    const added = slide(names[pick(8)]);
    if (!to) return;
    added.filepath = freePath(p, to.dirPath, added.slideTitle, '.md');
    p.files[added.filepath] = `# New ${pick(1000)}\n`;
    insert(to.slides, added, pick);
    return added;
  },
  'add a lesson'(p, pick) {
    const added = lesson(names[pick(8)], slide('Slide 1'));
    added.dirPath = freePath(p, 'birds', added.auName);
    added.slides[0].filepath = added.dirPath + '/slide-1.md';
    p.files[added.slides[0].filepath] = '';
    oneOf(p.course.blocks, pick)?.aus.push(added);
    return added;
  },
  'rename a title'(p, pick) {
    const title = names[pick(8)];
    const found = pick(3) ? anySlide(p, pick) : oneOf(listed(p), pick);
    if (!found) return;
    if ('slides' in found) found.auName = title;
    else found.slideTitle = title;
    return found;
  },
  'remove a slide'(p, pick) {
    const gone = take(p, pick);
    if (gone) delete p.files[gone.filepath];
    return gone;
  },
  'remove a lesson'(p, pick) {
    const { aus } = p.course.blocks[0];
    const [gone] = aus.splice(pick(aus.length || 1), 1);
    if (gone) removeFolder(p, gone.dirPath + '/', p.lower && p.lower + '/');
    return gone;
  },
  'edit the lower course'(p, pick) {
    const path = p.lower + '/start/slide-1.md';
    if (path in p.files) p.files[path] = `# Low ${pick(1000)}\n`;
    return undefined;
  },
  'move a slide'(p, pick) {
    const moved = take(p, pick);
    insert(oneOf(listed(p), pick)?.slides, moved, pick);
    return moved;
  },
  save: () => undefined,
};
/** Does one to three of these and saves. Tells everything that this changed. */
function sitting(seed: number, layout: number) {
  const pick = numbers(seed);
  const project = birds((p) => {
    p.files = {
      'birds/water/swan.md': '# Swan\n',
      'birds/water/duck.md': '# Duck\n',
      'birds/water/Assets/Images/lake.png': Uint8Array.of(0x89, 255, 0, 1),
      'birds/woods/owl.md': '# Owl\n',
      'birds/woods/quiz.md': quiz('one', 'two'),
      'birds/night/bat.md': '# Bat\n',
    };
    lessons(p).push(lesson('Night', slide('Bat')));
    for (const { dirPath, slides } of lessons(p))
      for (const item of slides)
        item.filepath = `${dirPath}/${item.slideTitle.toLowerCase()}.md`;
    p.course.buildTime = '2026-01-01T00:00:00.000Z';
    // Two of four layouts have the titles of the app, and two a course below a lesson.
    if (layout & 1)
      for (const { slides } of lessons(p))
        slides.forEach((item, i) => {
          const title = `Slide ${i + 1}`;
          const path = item.filepath.replace(/[^/]+$/, `slide-${i + 1}.md`);
          rename(p, item.filepath, path);
          Object.assign(item, { slideTitle: title, filepath: path });
        });
    if (layout & 2) {
      p.lower = 'birds/water/sub';
      addCourse(p, p.lower, '# Low\n');
    }
  });
  const before = snapshot(project);
  const things = new Map<object | undefined, string>();
  for (const au of listed(project)) {
    things.set(au, au.dirPath);
    for (const item of au.slides) things.set(item, item.filepath);
  }
  const done = Array.from(
    { length: 1 + pick(3) },
    () => Object.keys(daily)[pick(Object.keys(daily).length)],
  );
  const changed = done.map((name) => daily[name](project, pick));
  save(project, pick);
  // Something new, or something with a new name, also takes that name.
  const taken = changed.flatMap((thing) => {
    const now = thing as Partial<Slide & Lesson> | undefined;
    const path = now?.filepath ?? now?.dirPath;
    return [things.get(thing), path].filter((name) => name !== undefined);
  });
  return { before, after: snapshot(project), done, changed: new Set(taken) };
}

const pulls = Number(process.env.MERGE_CHECK_PULLS ?? 250);

// Set MERGE_CHECK_PULLS to run more pulls. MERGE_CHECK_SEED is their first seed too.
it('refuses no ordinary pull unless both sides changed the same thing', () => {
  const refusedPulls: unknown[] = [];
  const hidden: unknown[] = [];
  const count = { apart: 0, together: 0, refusedTogether: 0 };
  const lessonAsked = { apart: 0, together: 0 };
  for (let seed = first; seed < first + pulls; seed++) {
    const [one, two] = [0, 1].map((i) => sitting(2 * seed + i, seed % 4));
    const files = { base: one.before, mine: one.after, theirs: two.after };
    const together = [...one.changed].some((name) => two.changed.has(name));
    const group = together ? 'together' : 'apart';
    count[group]++;
    for (const swapped of [false, true]) {
      const outcome = run(files, seed, swapped);
      const { refusals, answers = [] } = outcome;
      const lost = [
        ...unnamed(outcome),
        ...unnamedPictures(outcome, 'birds/water/sub'),
      ];
      hidden.push(...lost.map((name) => [seed, swapped, name]));
      if (!swapped && answers.some(({ kind }) => kind === 'lesson'))
        lessonAsked[group]++;
      if (refusals.length === 0) continue;
      if (together) count.refusedTogether++;
      else
        refusedPulls.push({
          ...{ seed, swapped, mine: one.done, theirs: two.done },
          refusals: refusals.map((r) => r.message.split(' Your project is')[0]),
        });
    }
  }
  if (process.env.MERGE_CHECK_PULLS)
    process.stdout.write(
      JSON.stringify({ first, ...count, lessonAsked, refusedPulls, hidden }) +
        '\n',
    );
  expect({ refusedPulls, hidden }).toEqual({ refusedPulls: [], hidden: [] });
  expect(count.refusedTogether).toBe(0);
}, 3_600_000);
