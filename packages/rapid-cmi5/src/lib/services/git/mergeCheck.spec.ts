import { execFileSync } from 'node:child_process';
import { compileFunction } from 'node:vm';
import * as YAML from 'yaml';
import type { Choice, ReviewItem } from './mergeReview';

// The editor test setup substitutes the Markdown parser, so the real one is bundled.
// The bundler refuses the test page's byte arrays, so it runs in a process of its own.
const bundle = execFileSync(
  process.execPath,
  [
    '-e',
    `process.stdout.write(require('esbuild').buildSync({
      stdin: {
        contents: 'export * from "./mergeReview"; export * from "./mergeCheck"',
        resolveDir: '.',
      },
      platform: 'node',
      bundle: true,
      format: 'cjs',
      write: false,
    }).outputFiles[0].text)`,
  ],
  { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 26 },
);
type Core = typeof import('./mergeReview') & typeof import('./mergeCheck');
const core: { exports?: Core } = {};
compileFunction(bundle, ['module', 'require'])(core, require);
if (!core.exports) throw new Error('The bundle has no exports.');
const { checkMerge, review } = core.exports;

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
  files: Record<string, string | Uint8Array>;
}
const coursePath = 'birds/RC5.yaml';
const encode = (text: string | Uint8Array) =>
  typeof text === 'string' ? new TextEncoder().encode(text) : text;
const snapshot = ({ course, files }: Project) =>
  new Map(
    Object.entries({ [coursePath]: YAML.stringify(course), ...files }).map(
      ([path, text]) => [path, encode(text)],
    ),
  );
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

type Asked = ReviewItem & { choice: Choice };
interface Case {
  base?: Change;
  mine?: Change;
  theirs?: Change;
  result?: Change;
  choices?: Asked[];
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
): Asked {
  const options: Choice[] = ['mine', 'theirs', 'both'];
  const none = { base: null, mine: null, theirs: null };
  return { id: 'item', kind, title, options, choice, ...none, ...places };
}
const at = (title: string, text?: string, name = title.toLowerCase()) => ({
  ...{ kind: 'slide' as const, path: `birds/${name}.md`, title },
  ...{ size: 1, text },
});
const three = { base: at('Swan'), mine: at('Swan'), theirs: at('Swan') };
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
  it('names the slide in the words of the author and offers to end the pull', () => {
    expect(check({ mine })).toContainEqual({
      path: 'birds/swan.md',
      title: 'Swan',
      lesson: 'Water',
      course: 'Birds',
      message:
        '"Swan" in the lesson "Water" of the course "Birds" would be lost. End the pull to keep everything as it was.',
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
    const with_ = (choices: Asked[], result: Change) =>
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
  it('covers the slides of a lesson that the author let go', () => {
    const remove: Change = (p) => {
      lessons(p).shift();
      delete p.files['birds/swan.md'];
      delete p.files['birds/duck.md'];
    };
    const water = {
      ...{ kind: 'lesson' as const, path: coursePath, title: 'Water', size: 1 },
    };
    const choose = (choice: Choice) => [
      asked('removal', choice, { base: water, theirs: water }, 'Water'),
    ];
    const example = { mine: remove, theirs };
    expect(
      check({ ...example, result: remove, choices: choose('mine') }),
    ).toEqual([]);
    expect(
      check({ ...example, result: theirs, choices: choose('theirs') }),
    ).toEqual([]);
    expect(refused({ ...example, result: remove })).toContain('Swan');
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
  it('refuses a lost order', () => {
    const turn: Change = (p) => lessons(p)[0].slides.reverse();
    expect(
      check({ mine: turn, theirs: edit, result: both(turn, edit) }),
    ).toEqual([]);
    expect(refused({ mine: turn })).toEqual(['Swan']);
    expect(refused({ result: turn })).toEqual(['Duck']);
  });
  it('refuses a new slide away from its neighbours', () => {
    const add =
      (index: number): Change =>
      (p) => {
        lessons(p)[0].slides.splice(index, 0, slide('Crow'));
        p.files['birds/crow.md'] = '# Crow\n';
      };
    expect(check({ mine: add(1), result: add(1) })).toEqual([]);
    expect(refused({ mine: add(2), result: add(0) })).toEqual(['Crow']);
  });
  const crow =
    (name: string, text: string): Change =>
    (p) => {
      lessons(p)[0].slides.push({ ...slide('Crow'), filepath: name });
      p.files[name] = text;
    };
  it('refuses two slides on one path', () => {
    const [mine, theirs] = ['one', 'two'].map((s) => crow('birds/crow.md', s));
    expect(refused({ mine, theirs, result: both(mine, theirs) })).toContain(
      'birds/crow.md',
    );
    const result = both(mine, crow('birds/crow-2.md', 'two'));
    expect(check({ mine, theirs, result })).toEqual([]);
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
  it('refuses a result that is no course', () => {
    const result: Change = ({ files }) => (files[coursePath] = 'blocks: [');
    expect(refused({ result })).toContain(coursePath);
  });
  it('compares bytes when a version is no course', () => {
    const mine: Change = ({ files }) => (files[coursePath] = 'blocks: [');
    expect(check({ mine, result: mine })).toEqual([]);
    expect(refused({ mine })).toEqual([coursePath]);
  });
});

describe('quizzes', () => {
  const text = (...args: Parameters<typeof quiz>) =>
    write('quiz', quiz(...args));
  const mine = text('one mine', 'two', 'quiz', 'Mine');
  const theirs = text('one theirs', 'two theirs');
  const base = birds().files['birds/quiz.md'];
  const item = (choice: Choice, one = 'one mine', two = 'one theirs') => {
    const [b, m, t] = ['one', one, two].map((words) =>
      at('Quiz', JSON.stringify(question('q1', words))),
    );
    return asked('question', choice, { base: b, mine: m, theirs: t }, one);
  };
  it('accepts a slide that is exactly the chosen questions', () => {
    const example = { mine, theirs };
    expect(base).toBe(quiz('one', 'two'));
    const mixed = (first: string) => text(first, 'two theirs', 'quiz', 'Mine');
    const choose = (choice: Choice, result: Change) =>
      refused({ ...example, choices: [item(choice)], result });
    expect(choose('mine', mixed('one mine'))).toEqual([]);
    expect(choose('theirs', mixed('one theirs'))).toEqual([]);
    expect(choose('mine', mixed('one theirs'))).toContain('Quiz');
    expect(choose('mine', text('one mine', 'two theirs'))).toContain('Quiz');
    expect(choose('mine', mine)).toContain('Quiz');
    expect(refused({ ...example, result: mixed('one mine') })).toContain(
      'Quiz',
    );
    expect(
      refused({
        ...example,
        choices: [item('mine', 'another question')],
        result: mixed('one mine'),
      }),
    ).toContain('Quiz');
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
  const places = { base: at('Quiz'), mine: at('Quiz'), theirs: at('Quiz') };
  const keepBoth = [asked('slide', 'both', places, 'Quiz')];
  it('accepts a copy with a new quiz id and nothing else', () => {
    const result = (words: string) =>
      refused({
        ...{ mine, theirs, choices: keepBoth },
        result: both(mine, copy(words)),
      });
    expect(result(quiz('one theirs', 'two theirs', 'quiz-2'))).toEqual([]);
    expect(result(quiz('one theirs', 'two theirs'))).toEqual([]);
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
  it('refuses a new quiz id that no copy needs', () => {
    const result = text('one theirs', 'two theirs', 'quiz-2');
    expect(refused({ theirs, result })).toContain('Quiz');
  });
  it('refuses a new id in an example that shows how a quiz is written', () => {
    const shown = (id: string) => '````\n' + quiz('one', 'two', id) + '````\n';
    const result = both(mine, copy(shown('quiz-2')));
    const example = { mine, theirs: write('quiz', shown('quiz')) };
    expect(refused({ ...example, result, choices: keepBoth })).toContain(
      'Quiz',
    );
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

const edits: Record<string, (p: Project, pick: Draw) => void> = {
  'add slide'(p, pick) {
    const added = slide(titles[pick(5)]);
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
    if (found) found.slideTitle = titles[pick(5)];
  },
  'rename slide'(p, pick) {
    const found = anySlide(p, pick);
    const path = `birds/${titles[pick(5)]}.md`;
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
  'add file'(p, pick) {
    const name = ['pond.png', 'Pond.png', 'crow.md', 'Rook.md'][pick(4)];
    p.files['birds/' + name] ??= Uint8Array.of(255, pick(3));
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
}
function example(seed: number): Example {
  const pick = numbers(seed);
  const some = () =>
    Array.from({ length: 1 + pick(3) }, () => ({
      name: Object.keys(edits)[pick(Object.keys(edits).length)],
      seed: pick(2 ** 31),
    }));
  const random = { mine: some(), theirs: some(), choices: pick(2 ** 31) };
  // Two authors rarely meet in one quiz by chance.
  if (pick(10) === 0)
    for (const side of [random.mine, random.theirs])
      side.push({ name: 'change question', seed: pick(2 ** 31) });
  return random;
}
const start: Change = ({ course }) =>
  course.blocks.push({ blockName: 'Second', aus: [lesson('Night')] });
const edited = (list: Edit[]) =>
  snapshot(
    birds((p) => {
      start(p);
      for (const { name, seed } of list) edits[name](p, numbers(seed));
    }),
  );

const opposite = (choice: Choice): Choice =>
  choice === 'both' ? choice : choice === 'mine' ? 'theirs' : 'mine';
const turn = (item: Asked): Asked => ({
  ...{ ...item, mine: item.theirs, theirs: item.mine },
  choice: opposite(item.choice),
});

/** Merges and checks an example. The merge can also end with an error of its own. */
function run({ mine, theirs, choices }: Example, swapped = false) {
  const one = edited(mine);
  const two = edited(theirs);
  const files = {
    base: edited([]),
    mine: swapped ? two : one,
    theirs: swapped ? one : two,
  };
  // Equal names of both commits give an item the same id when the sides are swapped.
  const input = { commits: { base: 'a', mine: 'b', theirs: 'b' }, files };
  try {
    const { items } = review(input, []);
    const answers = items.map((item): Asked => {
      const letters = [...item.id].reduce(
        (sum, letter) => Math.imul(sum, 31) + letter.charCodeAt(0),
        choices,
      );
      const choice = item.options[numbers(letters)(item.options.length)];
      return { ...item, choice: swapped ? opposite(choice) : choice };
    });
    const { target } = review(input, answers);
    if (!target) throw new Error('The merge has no result.');
    const result = new Map(files.mine);
    for (const [path, bytes] of target)
      if (bytes) result.set(path, bytes);
      else result.delete(path);
    const refusals = checkMerge({ files, result, choices: answers });
    return { files, result, answers, refusals, problem: '' };
  } catch (error) {
    return { problem: String(error).replace(/^Error: /, '') };
  }
}
type Run = ReturnType<typeof run>;
/** What went wrong, without the names of this example. */
const kindsOf = ({ refusals = [], problem }: Run) =>
  problem
    ? ['The merge stops: ' + problem.split(':')[0]]
    : refusals.map(({ message }) =>
        message
          .replace(/^".*" (?=was|would|could)/, '')
          .replace(/ End the pull.*/, ''),
      );

/** Leaves out edits as long as the same thing goes wrong. */
function smallest(from: Example, kind: string): Example {
  for (const side of ['mine', 'theirs'] as const)
    for (const [i] of from[side].entries()) {
      const less = { ...from, [side]: from[side].filter((_, n) => n !== i) };
      if (kindsOf(run(less)).includes(kind)) return smallest(less, kind);
    }
  return from;
}

/** The merged project without the order that new entries get, and without paths. */
function contents({ result }: Run) {
  const course: Project['course'] = YAML.parse(
    new TextDecoder().decode(result?.get(coursePath)),
  );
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
  const files = [...rest].map(([path, bytes]) => path + String(bytes));
  return { values, lines: lines.sort(), files: files.sort() };
}

/** Changes that lose something, whatever the result is. */
const damages: Record<string, (p: Project, pick: Draw) => unknown> = {
  'a changed byte'({ files }, pick) {
    const path = oneOf(Object.keys(files), pick) ?? '';
    const bytes = Uint8Array.from(encode(files[path]));
    bytes[pick(bytes.length)] ^= 1;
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
  if (!files || !result) return [];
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

const amount = Number(process.env.MERGE_CHECK_CASES ?? 250);
const first = Number(process.env.MERGE_CHECK_SEED ?? 1);

// Set MERGE_CHECK_CASES to run more cases, and MERGE_CHECK_SEED to start at another one.
it('finds every loss after random edits on both sides', () => {
  const report = new Map<string, { count: number; example: Example }>();
  const asks: Record<string, number> = {};
  const missed: unknown[] = [];
  const mirror: unknown[] = [];
  const differs: number[] = [];
  let [refusedCases, stopped, compared] = [0, 0, 0];
  for (let seed = first; seed < first + amount; seed++) {
    const random = example(seed);
    const outcome = run(random);
    const swapped = run(random, true);
    const kinds = new Set(kindsOf(outcome));
    if (outcome.problem) stopped++;
    else if (kinds.size > 0) refusedCases++;
    else missed.push(...unseen(outcome, seed).map((name) => [seed, name]));
    for (const { kind } of outcome.answers ?? [])
      asks[kind] = (asks[kind] ?? 0) + 1;

    // A copy is always made of the other side, so "both" is left out from here.
    const { files, result, answers = [] } = outcome;
    const copies = answers.some(({ choice }) => choice === 'both');
    if (files && result && !copies) {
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
      else report.set(kind, { count: 1, example: smallest(random, kind) });
    }
  }
  if (process.env.MERGE_CHECK_CASES)
    process.stdout.write(
      JSON.stringify({
        ...{ first, amount, refusedCases, stopped, compared, asks },
        ...{ differs, mirror, missed, report: [...report] },
      }) + '\n',
    );
  expect({ mirror, missed }).toEqual({ mirror: [], missed: [] });
  // More refusals than this mean that the merge or the check got worse.
  expect((refusedCases + stopped) / amount).toBeLessThan(0.06);
}, 3_600_000);
