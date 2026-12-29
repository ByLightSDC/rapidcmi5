import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { checkLessonIds, type CourseData } from '@rapid-cmi5/cmi5-build-common';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import * as YAML from 'yaml';
import { outline, manifest } from './courseComparison';
import type { Decision, ReviewItem, Sources } from './mergeReview';
import { compileFunction } from 'node:vm';

// The editor test setup substitutes the Markdown parser. Bundle the actual save validators.
// The bundler refuses the test page's byte arrays, so it runs in a process of its own.
const bundle = execFileSync(
  process.execPath,
  [
    '-e',
    `process.stdout.write(require('esbuild').buildSync({
      entryPoints: ['mergeReview.ts'],
      platform: 'node',
      bundle: true,
      format: 'cjs',
      write: false,
    }).outputFiles[0].text)`,
  ],
  { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 26 },
);
const core: { exports?: typeof import('./mergeReview') } = {};
compileFunction(bundle, ['module', 'require'])(core, require);
if (!core.exports) throw new Error('The bundle has no exports.');
const { changes, readSources, review } = core.exports;

type Files = Record<string, string | Uint8Array>;
const bytes = (s: string) => new TextEncoder().encode(s);
const decode = (data?: Uint8Array | null) =>
  new TextDecoder().decode(data ?? undefined);
const path = 'course/RC5.yaml';
const file = (name: string) => 'course/' + name + '.md';

function course(
  slides: Record<string, string>,
  fields = {},
  groups = [Object.keys(slides)],
) {
  const aus = groups.map((names, i) => ({
    auName: 'Lesson ' + i,
    dirPath: 'course/' + i,
    slides: names.map((name) => ({
      slideTitle: name,
      filepath: file(name),
      unknown: true,
    })),
  }));
  return {
    [path]: YAML.stringify({
      blocks: [{ blockName: 'First', aus }],
      courseTitle: 'Birds',
      ...fields,
    }),
    ...Object.fromEntries(Object.entries(slides).map(([k, v]) => [file(k), v])),
  };
}

async function repository() {
  const fs = createFsFromVolume(new Volume());
  const repo = { fs, dir: '/project', gitdir: '/project/.git' };
  await git.init(repo);
  async function commit(files: Files, parent: string[] = []) {
    async function treeAt(prefix: string) {
      const tree: git.TreeEntry[] = [];
      const names = Object.keys(files)
        .filter((p) => p.startsWith(prefix))
        .map((p) => p.slice(prefix.length).split('/')[0]);
      for (const path of new Set(names)) {
        const content = files[prefix + path];
        if (content === undefined) {
          const oid = await treeAt(prefix + path + '/');
          tree.push({ path, mode: '040000', type: 'tree', oid });
        } else {
          const blob = typeof content === 'string' ? bytes(content) : content;
          const oid = await git.writeBlob({ ...repo, blob });
          const mode = path === 'link' ? '120000' : '100644';
          tree.push({ path, mode, type: 'blob', oid });
        }
      }
      return git.writeTree({ ...repo, tree });
    }
    return git.commit({
      ...repo,
      parent,
      tree: await treeAt(''),
      message: 'Course',
      author: { name: 'Author', email: 'author@example.com' },
      noUpdateBranch: true,
    });
  }
  return { project: { git, ...repo }, commit };
}

async function history(original: Files, own: Files, other: Files) {
  const { project, commit } = await repository();
  const base = await commit(original);
  const mine = await commit(own, [base]);
  const theirs = await commit(other, [base]);
  project.fs.writeFileSync('/project/notes', 'unsaved');
  const sources = await readSources(project, { base, mine, theirs });
  expect(project.fs.readFileSync('/project/notes', 'utf8')).toBe('unsaved');
  const start = review(sources, []);
  const choose = (...choices: Decision['choice'][]) =>
    review(
      sources,
      choices.map((choice, i) => ({ choice, id: start.items[i].id })),
    ).target;
  return { sources, ...start, choose };
}

it('waits for every slide and binary decision and replays exact bytes from commits', async () => {
  const pic = (n: number) => Uint8Array.of(0x89, 255, 0, n);
  const mine = 'one\r\ntwo\nend';
  const theirs = 'start\ntwo\nthree  ';
  const version = (s: string, n: number) => ({
    ...course({ a: s }),
    pic: pic(n),
  });
  const r = await history(
    version('start\ntwo\nend', 1),
    version(mine, 2),
    version(theirs, 3),
  );
  expect(r.target).toBeNull();
  expect(r.items).toMatchObject([
    { kind: 'slide', lesson: 'Lesson 0', course: 'Birds' },
    { kind: 'file', mine: { size: 4 }, options: ['mine', 'theirs'] },
  ]);
  expect(r.choose('mine')).toBeNull();
  expect(r.choose('mine', 'both')).toBeNull();
  expect(r.choose('mine', 'theirs')?.get('pic')).toEqual(pic(3));
  expect(r.choose('mine', 'theirs')?.get(file('a'))).toEqual(bytes(mine));
  expect(r.choose('theirs', 'mine')?.get(file('a'))).toEqual(bytes(theirs));
  expect(review(r.sources, [{ id: 'old', choice: 'mine' }]).target).toBeNull();
});

it('takes identical edits, additions and deletions and records both authors', async () => {
  const r = await history(
    { ...course({ a: 'old', b: 'b' }), notes: 'old' },
    course({ a: 'same', b: 'b', c: 'c' }),
    course({ a: 'same' }),
  );
  expect(r.items).toEqual([]);
  expect(r.target?.get(file('b'))).toBeNull();
  expect(r.target?.get('notes')).toBeNull();
  expect(r.target?.get(file('c'))).toEqual(bytes('c'));
  expect(r.combined).toContainEqual(
    expect.objectContaining({
      kind: 'slide',
      side: 'both',
      change: 'edited',
      path: file('a'),
    }),
  );
});

const question = (id: string, prompt: string, key = 'original') =>
  JSON.stringify({ cmi5QuestionId: id, question: prompt, key, feedback: key });
const quiz = (id: string, ...items: string[]) =>
  [
    ':::quiz',
    '```json',
    '{ "cmi5QuizId": "' + id + '", "questions": [' + items.join(',  ') + ']}',
    '```',
    ':::',
  ].join('\r\n');
const q = question('q1', 'One');

it('asks about the whole slide when both sides changed its quiz', async () => {
  const v = (a: string, b: string, c: string) =>
    course({ a: quiz('A', a, b, c) });
  const m = question('q1', 'mine');
  const t = question('q1', 'theirs');
  for (const pair of [
    [m, t],
    [q, q],
  ]) {
    const r = await history(
      v(q, question('2', 'x'), question('3', 'z')),
      v(pair[0], question('2', 'mine'), question('3', 'z')),
      v(pair[1], question('2', 'x'), question('3', 'theirs')),
    );
    expect(r.items.map((i) => i.kind)).toEqual(['slide']);
  }
});

it('gives a second slide a free filename and new quiz id and forgets the copy on replay', async () => {
  const version = (s: string) => course({ a: s, 'a-2': quiz('A-2', q) });
  const other = 'their text\r\n' + quiz('A', q);
  const r = await history(
    course({ 'a-2': quiz('A-2', q) }),
    version(quiz('A', q)),
    version(other),
  );
  const both = r.choose('both');
  expect(both?.get(file('a'))).toEqual(bytes(quiz('A', q)));
  expect(both?.get(file('a-3'))).toEqual(
    bytes('their text\r\n' + quiz('A-3', q)),
  );
  expect(decode(both?.get(path))).toMatch(
    /slideTitle: a\n[^]*slideTitle: a \(2\)[^]*slideTitle: a-2/,
  );
  expect(r.choose('both')).toEqual(both);
  expect(r.choose('theirs')?.has(file('a-3'))).toBe(false);
});

it('matches unique bytes then quiz ids but never a position or question id', async () => {
  const base = course({
    a: 'same',
    b: 'same',
    c: quiz('C', q),
    d: quiz('D', q),
    e: 'unique',
  });
  const current = course({
    u: 'same',
    v: 'same',
    w: quiz('C', question('q1', 'changed')),
    x: quiz('X', q),
    y: 'unique',
  });
  const {
    sources: { files },
  } = await history(base, current, base);
  const rows = changes(files.base, files.mine).filter(
    (r) => r.kind === 'slide',
  );
  expect(rows.filter((r) => r.before && r.after)).toMatchObject([
    {
      before: { title: 'c' },
      after: { title: 'w' },
      changes: ['edited', 'renamed'],
    },
    { before: { title: 'e' }, after: { title: 'y' }, changes: ['renamed'] },
  ]);
  expect(rows.filter((r) => !r.before)).toHaveLength(3);
  expect(rows.filter((r) => !r.after)).toHaveLength(3);
  expect(
    changes(new Map(), files.mine).filter((r) => r.kind === 'slide'),
  ).toHaveLength(5);
});

it('combines a rename and an edit in either direction and asks about different names', async () => {
  const original = course({ a: 'base' });
  const rename = course({ b: 'base' });
  const edit = course({ a: 'edited' });
  for (const [m, t] of [
    [rename, edit],
    [edit, rename],
  ]) {
    const r = await history(original, m, t);
    expect(r.target?.get(file('a'))).toBeNull();
    expect(r.target?.get(file('b'))).toEqual(bytes('edited'));
    expect(decode(r.target?.get(path))).toContain(file('b'));
  }
  const r = await history(original, rename, course({ c: 'base' }));
  expect(r.items.map((i) => i.kind)).toEqual(['slide']);
  expect(r.choose('theirs')?.get(file('c'))).toEqual(bytes('base'));
  expect(r.choose('theirs')?.get(file('b'))).toBeNull();
});

it('keeps or removes an edited slide and its entry together', async () => {
  const r = await history(
    course({ a: 'base' }),
    course({}),
    course({ a: 'edited' }),
  );
  expect(r.items).toMatchObject([{ kind: 'removal', mine: null }]);
  expect(r.choose('mine')?.get(file('a'))).toBeNull();
  expect(decode(r.choose('mine')?.get(path))).not.toContain(file('a'));
  expect(r.choose('theirs')?.get(file('a'))).toEqual(bytes('edited'));
  expect(decode(r.choose('theirs')?.get(path))).toContain(file('a'));
});

it('takes the chosen order and retains independent insertions', async () => {
  const arrange = (names: string) =>
    course(Object.fromEntries([...names].map((n) => [n, n])));
  const r = await history(arrange('abc'), arrange('bacd'), arrange('acbe'));
  expect(r.items.map((i) => i.kind)).toEqual(['order']);
  expect(decode(r.choose('theirs')?.get(path))).toMatch(
    /a.md[^]*c.md[^]*b.md[^]*e.md/,
  );
  expect(decode(r.choose('mine')?.get(path))).toMatch(
    /b.md[^]*a.md[^]*c.md[^]*d.md/,
  );
});

it('moves a slide once across lessons and asks about competing destinations', async () => {
  const place = (n: number) =>
    course(
      { a: 'text' },
      {},
      [0, 1, 2].map((i) => (i === n ? ['a'] : [])),
    );
  const r = await history(place(0), place(1), place(2));
  // All three lessons are one question, because the slide can be in one of them only.
  expect(r.items).toMatchObject([
    { kind: 'lesson', title: 'Lesson 0, Lesson 1, Lesson 2' },
  ]);
  expect(r.choose('mine')?.get(path)).toEqual(bytes(place(1)[path]));
  expect(r.choose('theirs')?.get(path)).toEqual(bytes(place(2)[path]));
  const single = await history(place(0), place(1), place(0));
  expect(single.target?.get(path)).toEqual(bytes(place(1)[path]));
});

it('merges unknown nested values and distinguishes a deletion from a null value', async () => {
  const v = (n: number, extra: object) =>
    course({ a: 'same' }, { buildTime: n, extra });
  const r = await history(
    v(0, { x: 1 }),
    v(1, { x: null, buildTime: 'preserve' }),
    v(2, { y: 3 }),
  );
  expect(r.items.map((i) => i.kind)).toEqual(['field']);
  const result = (choice: Decision['choice']) =>
    YAML.parse(decode(r.choose(choice)?.get(path)));
  expect(result('mine').extra).toEqual({
    x: null,
    buildTime: 'preserve',
    y: 3,
  });
  expect(result('theirs').extra).toEqual({ buildTime: 'preserve', y: 3 });
});

it('decides course removal against a child edit once without taking neighboring files', async () => {
  const r = await history(
    course({ a: 'x' }),
    { notes: 'y' },
    course({ a: 'z' }),
  );
  expect(r.items.map((i) => i.kind)).toEqual(['course']);
  expect(r.choose('mine')?.get(file('a'))).toBeNull();
  expect(r.choose('theirs')?.get(file('a'))).toEqual(bytes('z'));
  expect(r.choose('theirs')?.get('notes')).toEqual(bytes('y'));
});

it('warns before choosing a broken manifest and preserves non-text files', async () => {
  const r = await history(
    { [path]: '[]', f: 'text' },
    { [path]: '[', f: Uint8Array.of(255) },
    { [path]: '{}', f: '' },
  );
  expect(r.items[0].warning).toMatch(/missing slides/i);
  expect(r.choose('mine', 'mine')?.get('f')).toEqual(Uint8Array.of(255));
  expect(r.choose('theirs', 'theirs')?.get('f')).toEqual(bytes(''));
});

it('refuses links, file against folder and missing Git objects', async () => {
  await expect(history({}, { link: 'outside' }, {})).rejects.toThrow(
    'Unsupported',
  );
  await expect(
    history({}, { file: 'x' }, { 'file/child': 'y' }),
  ).rejects.toThrow('Unsupported');
  const { project, commit } = await repository();
  const base = await commit({ notes: 'ok' });
  await expect(
    readSources(project, { base, mine: base, theirs: '1'.repeat(40) }),
  ).rejects.toThrow();
});

for (const release of ['v0.28.0', 'v0.28.0-web']) {
  it('keeps every byte of the original ' + release + ' projects', async () => {
    const root = join(
      __dirname,
      '../../../../../../test/old-courses',
      release,
      'projects',
    );
    for (const dir of readdirSync(root)) {
      const folder = join(root, dir);
      const files: Files = {};
      for (const f of readdirSync(folder, {
        recursive: true,
        withFileTypes: true,
      })) {
        if (f.isDirectory()) continue;
        const name = join(f.parentPath, f.name);
        files[relative(folder, name).split(sep).join('/')] = readFileSync(name);
      }
      const { project, commit } = await repository();
      const base = await commit(files);
      const sources = await readSources(project, {
        base,
        mine: base,
        theirs: base,
      });
      const { items, target } = review(sources, []);
      for (const name of Object.keys(files).filter(manifest))
        expect(outline(sources.files.mine, name)).toBeDefined();
      expect(items).toEqual([]);
      expect(target?.size).toBe(0);
      expect(sources.files.mine.size).toBe(Object.keys(files).length);
      for (const [name, data] of Object.entries(files))
        expect(
          Buffer.from(data).equals(sources.files.mine.get(name) ?? bytes('')),
        ).toBe(true);
    }
  });
}

function rename(name: string, add = false) {
  const dir = 'course/' + name;
  const yaml = course(
    add ? { a: 'one', b: 'two', c: 'three' } : { a: 'one', b: 'two' },
  )[path];
  return {
    [path]: yaml
      .replace('Lesson 0', name)
      .replace('course/0', dir)
      .replaceAll('filepath: course/', 'filepath: ' + dir + '/'),
    [dir + '/a.md']: 'one',
    [dir + '/b.md']: 'two',
    [dir + '/img/existing']: 'existing',
    ...(add ? { [dir + '/c.md']: 'three', [dir + '/img/pic']: 'picture' } : {}),
  };
}

it('applies one decision to a renamed lesson and all its file paths', async () => {
  const r = await history(rename('before'), rename('own'), rename('other'));
  expect(r.items).toMatchObject([{ kind: 'lesson', title: 'own' }]);
  expect(r.choose('mine')?.get(path)).toEqual(bytes(rename('own')[path]));
  expect(r.choose('mine')?.get('course/other/a.md')).toBeNull();
  expect(r.choose('theirs')?.get('course/own/a.md')).toBeNull();
  expect(r.choose('theirs')?.get(path)).toEqual(bytes(rename('other')[path]));
  expect(r.choose('theirs')?.get('course/other/a.md')).toEqual(bytes('one'));
});

it('restores the lesson when keeping an edited slide after a lesson removal', async () => {
  const r = await history(
    course({ a: 'base' }),
    course({}, {}, []),
    course({ a: 'edit' }),
  );
  expect(r.items).toMatchObject([
    { kind: 'lesson', mine: null, options: ['mine', 'theirs'] },
  ]);
  expect(r.items[0].slides).toMatchObject([{ title: 'a', change: 'edited' }]);
  expect(r.choose('theirs')?.get(file('a'))).toEqual(bytes('edit'));
  expect(decode(r.choose('theirs')?.get(path))).toContain('Lesson 0');
});

it('keeps metadata additions from both authors when deciding the slide text', async () => {
  const version = (name: string) => {
    const files = course({ a: name });
    files[path] = files[path].replace(
      'unknown: true',
      name + ': true\n            unknown: true',
    );
    return files;
  };
  const r = await history(
    course({ a: 'base' }),
    version('mine'),
    version('theirs'),
  );
  const result = decode(r.choose('mine')?.get(path));
  expect(result).toContain('mine: true');
  expect(result).toContain('theirs: true');
});

it('uses a whole slide for ambiguous questions and unrenderable bytes', async () => {
  const v = (s: string) => ({
    ...course({ a: '', b: '' }),
    [file('a')]: quiz('quiz', q, question('q1', s)),
    [file('b')]: Uint8Array.of(255, s.length),
  });
  const r = await history(v('b'), v('mine'), v('theirs'));
  expect(r.items.map((i) => i.kind)).toEqual(['slide', 'slide']);
  expect(r.choose('mine', 'theirs')?.get(file('b'))).toEqual(
    Uint8Array.of(255, 6),
  );
});

it('keeps the original for an unchanged course and records slide order separately from additions', async () => {
  const before = course({ a: 'A', b: 'B' });
  const after = course({ b: 'B', c: 'C', a: 'A' });
  const r = await history(before, before, after);
  const { base, theirs } = r.sources.files;
  expect(changes(base, base)).toEqual([]);
  expect(
    changes(base, theirs)
      .filter((c) => c.kind === 'slide')
      .map((c) => c.changes),
  ).toEqual([['order'], ['order'], ['added']]);
  expect(r.combined).toContainEqual(
    expect.objectContaining({ change: 'order', side: 'theirs' }),
  );
  expect(r.target?.get(path)).toEqual(bytes(after[path]));
});

const wayOn =
  'Your project is as it was before the pull. ' +
  'End the pull to keep everything as it was. ' +
  'The changes can be merged in Source Control.';

it('gives a renamed slide a free name beside another file', async () => {
  const notes = { ...course({ a: 'base' }), [file('b')]: 'notes' };
  await eachWay(
    course({ a: 'base' }),
    course({ b: 'base' }),
    notes,
    (result, r) => {
      expect(r.items).toEqual([]);
      const files = result();
      expect(files).toMatchObject({
        [file('b')]: 'notes',
        [file('b-2')]: 'base',
      });
      expect(files[file('a')]).toBeUndefined();
      expect(JSON.stringify(files[path])).toContain(file('b-2'));
    },
  );
});

it('keeps two new slides whose names differ only in capitals', async () => {
  const add = (name: string) => course({ a: 'a', [name]: name });
  const r = await history(course({ a: 'a' }), add('Crow'), add('crow'));
  expect(r).toMatchObject({ items: [], refusals: [] });
  expect(r.target?.get(file('Crow'))).toEqual(bytes('Crow'));
  expect(r.target?.get(file('crow'))).toBeNull();
  expect(r.target?.get(file('crow-2'))).toEqual(bytes('crow'));
});

it('asks once about files that some disks cannot hold side by side', async () => {
  const pic = (name: string) => ({ ['course/' + name]: name });
  for (const name of ['pic', 'pic/one'])
    await eachWay(
      course({}),
      { ...course({}), ...pic('Pic') },
      { ...course({}), ...pic(name) },
      (result, r) => {
        expect(kinds(r)).toEqual(['file']);
        expect(r.items[0].options).toEqual(['mine', 'theirs']);
        expect(result('mine')).toEqual(tree({ ...course({}), ...pic('Pic') }));
        expect(result('theirs')).toEqual(tree({ ...course({}), ...pic(name) }));
      },
    );
});

/** Hides a change of theirs from the merge. Only the last check still sees it. */
function overlook({ commits, files }: Sources, name: string): Sources {
  const theirs = new Map(files.theirs);
  const old = files.base.get(name);
  if (old) theirs.set(name, old);
  let reads = 0;
  return {
    commits,
    get files() {
      return reads++ === 0 ? files : { ...files, theirs };
    },
  };
}

it('gives the refusals of the last check instead of a target', async () => {
  const v = (text: string) => ({ ...course({ a: 'a' }), notes: text });
  const { sources } = await history(v('old'), v('old'), v('new'));
  expect(review(sources, []).target).not.toBeNull();
  const r = review(overlook(sources, 'notes'), []);
  expect(r.target).toBeNull();
  expect(r.refusals).toEqual([
    {
      path: 'notes',
      title: 'notes',
      lesson: undefined,
      course: undefined,
      message: `"notes" would be lost. ${wayOn}`,
    },
  ]);
});

it('checks only a result that has all answers', async () => {
  const v = (a: string, b: string) => course({ a, b });
  const { sources } = await history(
    v('a', 'b'),
    v('own', 'b'),
    v('other', 'new'),
  );
  const start = review(overlook(sources, file('b')), []);
  expect(kinds(start)).toEqual(['slide']);
  expect(start.refusals).toEqual([]);
  const answers = [{ id: start.items[0].id, choice: 'mine' as const }];
  const end = review(overlook(sources, file('b')), answers);
  expect(end.target).toBeNull();
  expect(end.refusals).toMatchObject([{ path: file('b') }]);
  // The question stays, because another answer can bring a result.
  expect(kinds(end)).toEqual(['slide']);
});

it('refuses a project that the merge cannot read and keeps the error', async () => {
  const r = await history(course({ a: 'a' }), course({ a: 'b' }), course({}));
  const broken = new Map(r.sources.files.mine);
  const error = new Error('unreadable');
  broken.get = () => {
    throw error;
  };
  const files = { ...r.sources.files, mine: broken };
  const { target, refusals } = review({ ...r.sources, files }, []);
  expect(target).toBeNull();
  expect(refusals).toMatchObject([
    { message: '"The project" could not be merged. ' + wayOn, cause: error },
  ]);
});

const [early, late] = ['2026-01-01T09:00:00.000Z', '2026-01-01T10:00:00.000Z'];
for (const [name, base, own, other, expected] of [
  ['the later time', 'x', early, late, late],
  ['the later time of another zone', 'x', '2026-01-01T09:30:00-01:00', late, 0],
  ['a time before a value that is no time', 'x', early, 'soon', early],
  ['a time before a removed value', 'x', early, undefined, early],
  ['a time before a number', 'x', '1970-01-01T00:00:00Z', 5, 0],
  ['the only change, also when it is earlier', late, early, late, early],
] as const)
  it('takes ' + name + ' as the build time of the course', async () => {
    const v = (buildTime: unknown) => course({ a: 'a' }, { buildTime });
    await eachWay(v(base), v(own), v(other), (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(result()[path]).toMatchObject({ buildTime: expected || own });
    });
  });

it('takes the incoming build time when neither side has a time', async () => {
  const v = (buildTime: unknown) => course({ a: 'a' }, { buildTime });
  for (const [own, other] of [
    ['one', 'two'],
    [2, 1],
  ]) {
    const r = await history(v('x'), v(own), v(other));
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(r.target?.get(path)).toEqual(bytes(v(other)[path]));
  }
});

for (const [name, own, other] of [
  ['the higher last number', '0.27.10', '0.27.9'],
  ['the higher middle number', '0.28.0', '0.9.7'],
  ['the higher first number', '1.0.0', '0.28.3'],
])
  it('takes the app version with ' + name, async () => {
    const v = (rc5Version: string) => course({ a: 'a' }, { rc5Version });
    await eachWay(v('0.0.1'), v(own), v(other), (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(result()[path]).toMatchObject({ rc5Version: own });
    });
  });

for (const other of ['0.28', '1.0.0-beta', '01.0.0', 'new', 2, undefined])
  it('asks when one app version is ' + other, async () => {
    const v = (rc5Version: unknown) => course({ a: 'a' }, { rc5Version });
    await eachWay(v('0.0.1'), v('0.27.0'), v(other), (_result, r) => {
      expect(r).toMatchObject({ target: null, refusals: [] });
      expect(r.items).toMatchObject([
        { kind: 'field', title: expect.stringContaining('rc5Version') },
      ]);
    });
  });

it('asks about a field with the name of the app version elsewhere', async () => {
  const v = (rc5Version: string) => course({ a: 'a' }, { x: { rc5Version } });
  const r = await history(v('0.0.1'), v('0.27.0'), v('0.28.0'));
  expect(r.items).toHaveLength(1);
});

for (const prompts of ['BA', 'BC', 'BB', 'XY']) {
  it('reviews the whole quiz after AB becomes ' + prompts, async () => {
    const v = (...names: string[]) =>
      course({
        a: quiz('Q', ...names.map((n, i) => question('Q_q' + (i + 1), n))),
      });
    const r = await history(v('A', 'B'), v(...prompts), v('edited', 'B'));
    expect(r.items.map((i) => i.kind)).toEqual(['slide']);
  });
}

it('merges two lessons that share a YAML theme alias', async () => {
  const v = (n: number) => {
    const f = course({ a: 'a', b: 'b' }, { buildTime: n }, [['a'], ['b']]);
    f[path] = f[path]
      .replace(
        'Lesson 0',
        'Lesson 0\n        lessonTheme: &theme {color: blue}',
      )
      .replace('Lesson 1', 'Lesson 1\n        lessonTheme: *theme');
    const [a, b] = YAML.parse(f[path]).blocks[0].aus;
    expect(a.lessonTheme).toBe(b.lessonTheme);
    return f;
  };
  expect((await history(v(0), v(1), v(2))).items).toEqual([]);
});

it('keeps a new slide beside another one that was renamed to its place', async () => {
  const own = course({ b: 'a' });
  const texts = (files: Record<string, unknown>) =>
    Object.entries(files)
      .flatMap(([name, text]) => (name === path ? [] : [text]))
      .sort();
  await eachWay(
    course({ a: 'a' }),
    own,
    course({ a: 'a', b: 'new' }),
    (result, r) => {
      expect(r.items).toEqual([]);
      expect(texts(result())).toEqual(['a', 'new']);
    },
  );
  // Without the first slide on the other side, its removal is the question.
  await eachWay(course({ a: 'a' }), own, course({ b: 'new' }), (result, r) => {
    expect(kinds(r)).toEqual(['removal']);
    expect(texts(result('mine'))).toEqual(['a', 'new']);
    expect(texts(result('theirs'))).toEqual(['new']);
  });
});

it('lists and unlists an existing file without deleting it', async () => {
  const listed = course({ a: 'a' });
  const loose = { ...course({}), [file('a')]: 'a' };
  for (const [base, mine] of [
    [listed, loose],
    [loose, listed],
  ]) {
    const r = await history(base, mine, base);
    expect(r.target?.has(file('a'))).toBe(false);
    expect(r.target?.get(path)).toEqual(bytes(mine[path]));
  }
});

for (const add of [false, true])
  it(
    'keeps all slides when a removed lesson has ' +
      (add ? 'a new slide' : 'a new setting'),
    async () => {
      const keep = add ? course({ a: 'a', b: 'b' }) : course({ a: 'a' });
      if (!add) keep[path] = keep[path].replace('Lesson 0', 'Renamed');
      const r = await history(course({ a: 'a' }), keep, course({}, {}, []));
      expect(r.items).toMatchObject([{ kind: 'lesson', theirs: null }]);
      expect(r.choose('mine')?.get(file('a'))).toEqual(bytes('a'));
      expect(r.choose('mine')?.get(path)).toEqual(bytes(keep[path]));
      expect(r.choose('theirs')?.get(file('a'))).toBeNull();
    },
  );

const examples = {
  long: quiz('A', q).replaceAll('```', '````'),
  mixed: quiz('A', q) + '\n```json\n{"cmi5QuizId":"bad",}\n```',
  independent: quiz('free', q),
};
for (const [name, other] of Object.entries(examples)) {
  it('changes only shared ids in ' + name + ' blocks', async () => {
    const r = await history(
      course({}),
      course({ a: quiz('A', q) }),
      course({ a: other }),
    );
    expect(decode(r.choose('both')?.get(file('a-2')))).toBe(
      other.replace('"A"', '"A-2"'),
    );
  });
}

it('takes a lesson as one piece when both sides changed its scenario', async () => {
  const v = (name: string): Record<string, string> => {
    const ksats = [{ title: name }];
    const json = JSON.stringify({ name, uuid: name, promptClass: true, ksats });
    const block = '\n```json\n' + json + '\n```\n:::';
    const f = course({ a: ':::scenario' + block + '\n\n:::consoles' + block });
    f[path] = f[path].replace(
      'Lesson 0',
      'Lesson 0\n        rangeosScenarioName: ' + name,
    );
    return f;
  };
  const r = await history(v('base'), v('own'), v('other'));
  // The save works these values out from all slides, so they fit no mix of slides.
  expect(r.items).toMatchObject([{ kind: 'lesson', title: 'Lesson 0' }]);
  expect(r.choose('mine')?.get(path)).toEqual(bytes(v('own')[path]));
  expect(r.choose('theirs')?.get(path)).toEqual(bytes(v('other')[path]));
  expect(r.choose('theirs')?.get(file('a'))).toEqual(
    bytes(v('other')[file('a')]),
  );
});

it('reads a real Git pack only once per comparison', async () => {
  const { project, commit } = await repository();
  const base = await commit(course({ a: 'a', b: 'b' }));
  const { fs, gitdir } = project;
  const root = gitdir + '/objects/';
  const oids = fs
    .readdirSync(root)
    .map(String)
    .filter((k) => k.length === 2)
    .flatMap((k) => fs.readdirSync(root + k).map((n) => k + String(n)));
  const { filename } = await git.packObjects({ ...project, oids, write: true });
  await git.indexPack({
    ...project,
    filepath: '.git/objects/pack/' + filename,
  });
  for (const id of oids)
    fs.unlinkSync(root + id.slice(0, 2) + '/' + id.slice(2));
  let reads = 0;
  const read = fs.promises.readFile.bind(fs.promises);
  const promises = {
    ...fs.promises,
    readFile: async (name: string, options: undefined) => {
      if (name.endsWith('.pack')) reads++;
      return read(name, options);
    },
  };
  await readSources(
    { ...project, fs: { promises } },
    { base, mine: base, theirs: base },
  );
  expect(reads).toBe(1);
});

it('retains one-sided comments and line endings', async () => {
  const f = course({ a: 'a' });
  const yaml = '# note\r\n' + f[path].replaceAll('\n', '\r\n');
  const r = await history(f, f, { ...f, [path]: yaml });
  expect(decode(r.target?.get(path))).toBe(yaml);
});

it('reviews leftover files separately when both remove the course', async () => {
  const name = 'course/pic';
  const r = await history(
    { ...course({}), [name]: 'old' },
    {},
    { [name]: 'edit', 'course/new': 'new' },
  );
  expect(r.items).toMatchObject([{ kind: 'file' }]);
  expect(r.choose('theirs')?.get(name)).toEqual(bytes('edit'));
  expect(r.choose('theirs')?.get('course/new')).toEqual(bytes('new'));
});

it('keeps a renamed lesson and the additions to the old one as two lessons', async () => {
  const r = await history(rename('old'), rename('new'), rename('old', true));
  expect(r.items).toMatchObject([
    { kind: 'lesson', title: 'new', options: ['mine', 'theirs', 'both'] },
  ]);
  const covers = (name: string, ...more: string[]) =>
    expect.arrayContaining(
      ['', '/a.md', '/b.md', '/img/existing', ...more].map(
        (end) => 'course/' + name + end,
      ),
    );
  expect(r.items[0].covers).toEqual({
    mine: covers('new'),
    theirs: covers('old', '/c.md', '/img/pic'),
  });
  expect(r.choose('mine')?.get('course/new/a.md')).toEqual(bytes('one'));
  expect(r.choose('mine')?.get('course/old/c.md')).toBeNull();
  const both = r.choose('both');
  expect(both?.get('course/new/b.md')).toEqual(bytes('two'));
  expect(both?.get('course/old/b.md')).toEqual(bytes('two'));
  expect(both?.get('course/old/c.md')).toEqual(bytes('three'));
  expect(both?.get('course/old/img/pic')).toEqual(bytes('picture'));
  const [{ aus }] = YAML.parse(decode(both?.get(path))).blocks;
  expect(aus).toMatchObject([
    { auName: 'new', dirPath: 'course/new', slides: [{}, {}] },
    { auName: 'old (2)', dirPath: 'course/old', slides: [{}, {}, {}] },
  ]);
});

it('reserves independent quiz ids across multiple copies', async () => {
  const mine = course({ a: quiz('A', q), b: 'own' });
  const other = course({ a: 'edit\n' + quiz('A', q), b: quiz('A-2', q) });
  const r = await history(course({}), mine, other);
  const both = r.choose('both', 'both');
  expect(decode(both?.get(file('b-2')))).toBe(quiz('A-2', q));
  expect(decode(both?.get(file('a-2')))).toContain('"A-3"');
});

type Lessons = Record<string, Record<string, string>>;
function lessons(groups: Lessons, extra: Files = {}, courseTitle = 'Birds') {
  const files: Files = { ...extra };
  const aus = Object.entries(groups).map(([auName, texts]) => {
    const dirPath = 'course/' + auName;
    const slides = Object.entries(texts).map(([slideTitle, data]) => {
      const name = slideTitle.replace(/ \((\d)\)$/, '-$1');
      const filepath = dirPath + '/' + name + '.md';
      files[filepath] = data;
      return { slideTitle, filepath };
    });
    return { auName, dirPath, slides };
  });
  const blocks = [{ blockName: 'First', aus }];
  files[path] = YAML.stringify({ courseTitle, blocks });
  return files;
}

// Runs the review from either side. The answers are written from the first one.
async function eachWay(
  original: Files,
  own: Files,
  other: Files,
  check: (
    result: (...choices: Decision['choice'][]) => Record<string, unknown>,
    r: Awaited<ReturnType<typeof history>>,
    swap: (choice: Decision['choice']) => Decision['choice'],
  ) => void,
) {
  for (const swapped of [false, true]) {
    const r = await (swapped
      ? history(original, other, own)
      : history(original, own, other));
    const swap = (choice: Decision['choice']) =>
      !swapped || choice === 'both'
        ? choice
        : choice === 'mine'
          ? 'theirs'
          : 'mine';
    const result = (...choices: Decision['choice'][]) => {
      const target = r.choose(...choices.map(swap));
      expect(target).not.toBeNull();
      const files = new Map<string, Uint8Array | null>(r.sources.files.mine);
      target?.forEach((data, name) => files.set(name, data));
      return tree(
        Object.fromEntries([...files].flatMap(([k, v]) => (v ? [[k, v]] : []))),
      );
    };
    check(result, r, swap);
  }
}
const broken = 'blocks: [';
const tree = (files: Files) =>
  Object.fromEntries(
    Object.entries(files).map(([name, data]) => {
      const value = typeof data === 'string' ? data : decode(data);
      const isRead = manifest(name) && value !== broken;
      return [name, isRead ? YAML.parse(value) : value];
    }),
  );
type Listed = { slideTitle: string; filepath: string };
const slidesOf = (files: Record<string, unknown>) =>
  YAML.parse(JSON.stringify(files[path])).blocks.flatMap(
    ({ aus }: { aus: { slides: Listed[] }[] }) =>
      aus.flatMap((au) => au.slides),
  ) as Listed[];
const withoutId = (text: string) =>
  text.replace(/("cmi5QuizId": )"[^"]*"/, '$1');
const kinds = (r: { items: { kind: string }[] }) => r.items.map((i) => i.kind);

const pictures = { 'course/N/pic': 'X', 'course/L/pic': 'Y' };
const one = { L: { S: 's' } };
const two = { L: { S: 's', T: 't' }, K: { X: 'x' } };
for (const [name, base, own, other, canKeepBoth] of [
  [
    'a removed lesson whose slide was moved out and edited',
    lessons(two),
    lessons({ L: { S: 'edit', T: 't' }, K: { X: 'x' } }),
    lessons({ K: { X: 'x', S: 's' } }),
    true,
  ],
  [
    'a slide edited on one side and moved into a removed lesson on the other',
    lessons({ L: { S: 's' }, K: { X: 'x', A: 'a' } }),
    lessons({ K: { X: 'x', A: 'edit' } }),
    lessons({ L: { S: 's', A: 'a' }, K: { X: 'x' } }),
    true,
  ],
  [
    'two lessons that are each removed on one side',
    lessons({ L: { S: 's' }, K: { X: 'x' } }),
    lessons({ L: { S: 'edit' } }),
    lessons({ K: { X: 'x', S: 's' } }),
    true,
  ],
  [
    'a slide edited on both sides and moved out of a removed lesson',
    lessons({ L: { S: quiz('A', q) }, K: { X: 'x' } }),
    lessons({ L: { S: 'own' + quiz('A', q) }, K: { X: 'x' } }),
    lessons({ K: { X: 'x', S: 'other' + quiz('A', q) } }),
    true,
  ],
  [
    'a slide moved and edited in one sitting beside an edit',
    lessons(two),
    lessons({ L: { T: 't' }, K: { X: 'x', S: 'edit' } }),
    lessons({ L: { S: 's', T: 'edit' }, K: { X: 'x' } }),
    true,
  ],
  [
    'a renamed lesson with one new slide name on both sides',
    lessons(one),
    lessons({ N: { S: 's', Summary: 'own' } }),
    lessons({ L: { S: 's', Summary: 'other' } }),
    true,
  ],
  [
    'a renamed lesson with a new picture on the other side',
    lessons(one),
    lessons({ N: { S: 's' } }, { 'course/N/pic': 'own' }),
    lessons(one, { 'course/L/pic': 'other' }),
    true,
  ],
  [
    'a renamed lesson that left a picture in its old folder',
    lessons(one),
    lessons({ N: { S: 's' } }, pictures),
    lessons(one, { 'course/L/pic': 'Z' }),
    false,
  ],
  [
    'a slide with an equal new name in a renamed lesson',
    lessons({ L: { S: 's', T: 't' } }),
    lessons({ L: { Summary: 's', T: 't' } }),
    lessons({ N: { Summary: 's', T: 't' } }),
    true,
  ],
  [
    'a slide moved out while the other side made a slide equal to one beside it',
    lessons(two),
    lessons({ L: { T: 't' }, K: { X: 'x', S: 's' } }),
    lessons({ L: { S: 's', T: 't', 'T (2)': 't' }, K: { X: 'x' } }),
    false,
  ],
  [
    'a slide moved out beside pictures whose names differ only in capitals',
    lessons(two),
    lessons({ L: { T: 't' }, K: { X: 'x', S: 's' } }),
    lessons(two, { 'course/L/pic': 'one', 'course/L/Pic': 'two' }),
    false,
  ],
  [
    'a slide that was moved on one side and copied on the other',
    lessons(two),
    lessons({ L: { S: 's', T: 't' }, K: { X: 'x', C: 's' } }),
    lessons({ L: { T: 't' }, K: { X: 'x', C: 's' } }),
    false,
  ],
  [
    'a renamed lesson on the folder of a new one',
    lessons(one),
    lessons({ N: { S: 's' } }),
    lessons({ ...one, N: { New: 'new' } }),
    true,
  ],
] as const)
  it('asks once about ' + name, async () => {
    await eachWay(base, own, other, (result, r) => {
      expect(kinds(r)).toEqual(['lesson']);
      expect(result('mine')).toEqual(tree(own));
      expect(result('theirs')).toEqual(tree(other));
      expect(r.items[0].options.includes('both')).toBe(canKeepBoth);
      if (!canKeepBoth) return;
      const files = result('both');
      const listed = slidesOf(files);
      // Every slide of both versions is there, each with a file and a quiz id of its own.
      expect(new Set(listed.map((slide) => slide.filepath)).size).toBe(
        listed.length,
      );
      const all = listed.map(({ filepath }) => String(files[filepath]));
      expect(all.map(withoutId).sort()).toEqual(
        [own, other]
          .flatMap((v) =>
            slidesOf(tree(v)).map((slide) => String(v[slide.filepath])),
          )
          .map(withoutId)
          .sort(),
      );
      const ids = all.flatMap(
        (text) => text.match(/"cmi5QuizId": "[^"]*"/g) ?? [],
      );
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

describe('the ids of two lessons that are both kept', () => {
  type Lesson = [auName: string, slides: Record<string, string>, more?: object];
  // Every lesson has a folder with its name, unless the case gives another one.
  const inBlocks = (lists: Record<string, Lesson[]>) => {
    const files = lessons({});
    const blocks = Object.entries(lists).map(([blockName, list]) => {
      const aus = list.map(([auName, texts, more]) => {
        const au = { auName, dirPath: 'course/' + auName, ...more };
        const slides = Object.entries(texts).map(([slideTitle, data]) => {
          const filepath = `${au.dirPath}/${slideTitle}.md`;
          files[filepath] = data;
          return { slideTitle, filepath };
        });
        return { ...au, slides };
      });
      return { blockName, aus };
    });
    files[path] = YAML.stringify({
      ...{ courseTitle: 'Birds', courseId: 'https://example.com/birds' },
      blocks,
    });
    return files;
  };
  const net = (...list: Lesson[]) => inBlocks({ Net: list });
  async function keepBoth(original: Files, own: Files, other: Files) {
    const r = await history(original, own, other);
    const answers = r.items.map(() => 'both' as const);
    const target = r.choose(...answers);
    expect(r.choose(...answers)).toEqual(target);
    const course: CourseData = YAML.parse(decode(target?.get(path)));
    // The build reads a line without a value as no line.
    const asRead = structuredClone(course);
    for (const au of asRead.blocks[0].aus) if (!au.keptId) delete au.keptId;
    const { combined } = review(
      r.sources,
      r.items.map(({ id }) => ({ id, choice: 'both' })),
    );
    return {
      build: () => checkLessonIds(asRead),
      ids: course.blocks[0].aus.map(({ auName, keptId }) => [auName, keptId]),
      copied: combined.flatMap(({ kind, change, title }) =>
        kind === 'lesson' && change === 'copied' ? [title] : [],
      ),
    };
  }
  const slides = { S: 's', T: 't' };
  const edited = { S: 's', T: 'edit' };
  const others = { X: 'x', Y: 'y' };
  const line = { keptId: 'net/intro' };
  const intro = net(['Intro', slides]);

  it.each([
    [
      'both renamed the lesson',
      intro,
      net(['Start', slides, line]),
      net(['Begin', edited, line]),
      [['Start', 'net/intro'], ['Begin (2)']],
      [['Begin', 'net/intro'], ['Start (2)']],
    ],
    [
      'both gave it one name in two folders',
      intro,
      net(['Start', slides, line]),
      net(['Start', edited, { ...line, dirPath: 'course/Start-1' }]),
      [['Start', 'net/intro'], ['Start (2)']],
      [['Start', 'net/intro'], ['Start (2)']],
    ],
    [
      'both renamed a lesson that was renamed before',
      net(['One', slides, line]),
      net(['Two', slides, line]),
      net(['Three', edited, line]),
      [['Two', 'net/intro'], ['Three (2)']],
      [['Three', 'net/intro'], ['Two (2)']],
    ],
    [
      'only one side renamed it',
      intro,
      net(['Intro', edited]),
      net(['Start', slides, line]),
      [['Intro'], ['Start (2)']],
      [['Start', 'net/intro'], ['Intro (2)']],
    ],
    [
      'nobody has a kept id',
      intro,
      net(['Intro', slides, { dirPath: 'course/one' }]),
      net(['Intro', edited, { dirPath: 'course/two' }]),
      [['Intro'], ['Intro (2)']],
      [['Intro'], ['Intro (2)']],
    ],
    [
      'another lesson has the name of the copy',
      net(['Intro', slides], ['Begin (2)', others]),
      net(['Start', slides, line], ['Begin (2)', others]),
      net(['Begin', edited, line], ['Begin (2)', others]),
      [['Start', 'net/intro'], ['Begin (3)'], ['Begin (2)']],
      [['Begin', 'net/intro'], ['Start (2)'], ['Begin (2)']],
    ],
    [
      'the kept id has no value',
      intro,
      net(['Start', slides, { keptId: null }]),
      net(['Begin', edited, { keptId: null }]),
      [
        ['Start', null],
        ['Begin (2)', null],
      ],
      [
        ['Begin', null],
        ['Start (2)', null],
      ],
    ],
    [
      'only one side renamed it and the other kept id has no value',
      intro,
      net(['Intro', edited, { keptId: null }]),
      net(['Start', slides, line]),
      [['Intro', null], ['Start (2)']],
      [
        ['Start', 'net/intro'],
        ['Intro (2)', null],
      ],
    ],
  ] as const)(
    'stay with the version of this project when %s',
    async (_, original, one, two, first, second) => {
      for (const [own, other, expected] of [
        [one, two, first],
        [two, one, second],
      ] as const) {
        const { ids, build, copied } = await keepBoth(original, own, other);
        // A lesson without the line is written here with its name alone.
        expect(ids.map((id) => id.filter((v) => v !== undefined))).toEqual(
          expected,
        );
        expect(copied).toEqual([expected[1][0]]);
        expect(build).not.toThrow();
      }
    },
  );

  it('are told apart by their version when the copies stand first', async () => {
    const { ids, build } = await keepBoth(
      net(['L', slides], ['K', others]),
      net(
        ['L2', slides, { keptId: 'net/l' }],
        ['K2', others, { keptId: 'net/k' }],
      ),
      net(
        ['L3', { S: 's' }, { keptId: 'net/l' }],
        ['K3', { ...others, Z: 't' }, { keptId: 'net/k' }],
      ),
    );
    expect(ids).toEqual([
      ['L3', undefined],
      ['K3', undefined],
      ['L2', 'net/l'],
      ['K2', 'net/k'],
    ]);
    expect(build).not.toThrow();
  });

  it('leave a kept id that no other lesson has', async () => {
    const { ids, build } = await keepBoth(
      intro,
      net(['New', slides, line]),
      net(['Intro', slides], ['New', { Z: 'z' }, { keptId: 'net/old' }]),
    );
    expect(ids).toEqual([
      ['New', 'net/intro'],
      ['Intro (2)', undefined],
      ['New', 'net/old'],
    ]);
    expect(build).not.toThrow();
  });

  it('leave two new lessons with one name when nobody has a kept id', async () => {
    const { ids } = await keepBoth(
      intro,
      net(['New', slides]),
      net(['Intro', slides], ['New', { Z: 'z' }]),
    );
    expect(ids.map(([auName]) => auName)).toEqual(['New', 'Intro (2)', 'New']);
  });

  it.each([
    [
      'a new lesson has it by its name',
      net(['Intro', slides]),
      net(['Start', slides]),
      net(
        ['Begin', edited, line],
        ['Intro', { Z: 'z' }, { dirPath: 'course/2' }],
      ),
      [['Start'], ['Begin (2)', 'net/intro'], ['Intro']],
    ],
    [
      'a new lesson has the same line',
      net(['Intro', slides]),
      net(['Start', slides]),
      net(['Begin', edited, line], ['Extra', { Z: 'z' }, line]),
      [['Start'], ['Begin (2)', 'net/intro'], ['Extra', 'net/intro']],
    ],
    [
      'another lesson got it with a new name',
      net(['Intro', slides], ['Other', others]),
      net(['Start', slides], ['Other', others]),
      net(
        ['Begin', edited, line],
        ['Intro', others, { dirPath: 'course/Other' }],
      ),
      [['Start'], ['Begin (2)', 'net/intro'], ['Intro']],
    ],
    [
      'the copy has it by its name and a new lesson by its line',
      net(['L', slides], ['K', others]),
      net(['L2', slides], ['K2', others]),
      net(
        ['L3', { S: 's' }],
        ['K3', { ...others, Z: 't' }],
        ['Extra', { Z: 'z' }, { keptId: 'net/l3' }],
      ),
      [['L3'], ['K3'], ['Extra', 'net/l3'], ['L2'], ['K2']],
    ],
  ] as const)(
    'stay as they came when no lesson of this project has the id and %s',
    async (_, original, own, other, expected) => {
      const { ids, build } = await keepBoth(original, own, other);
      expect(ids.map((id) => id.filter((v) => v !== undefined))).toEqual(
        expected,
      );
      expect(build).toThrow('Only the author knows which of them');
    },
  );

  it('stay with a lesson of this project that the other side renamed', async () => {
    const { ids, build } = await keepBoth(
      net(['Intro', others], ['L', slides]),
      net(['Intro', others], ['L2', slides]),
      net(
        ['Start', others, { ...line, dirPath: 'course/Intro' }],
        ['L3', edited, line],
      ),
    );
    expect(ids).toEqual([
      ['Start', 'net/intro'],
      ['L2', undefined],
      ['L3 (2)', undefined],
    ]);
    expect(build).not.toThrow();
  });

  it('leave a kept id that a lesson of this project no longer has', async () => {
    const { ids, build } = await keepBoth(
      net(['Intro', others], ['L', slides]),
      net(['Intro', others], ['L2', slides]),
      net(['Other', others, { dirPath: 'course/Intro' }], ['L3', edited, line]),
    );
    expect(ids).toEqual([
      ['Other', undefined],
      ['L2', undefined],
      ['L3 (2)', 'net/intro'],
    ]);
    expect(build).not.toThrow();
  });

  it('stay as they came when a lesson got the id only by a move to another block', async () => {
    const web = { keptId: 'web/intro' };
    const { ids, build } = await keepBoth(
      inBlocks({ Web: [['Intro', slides]], Net: [['Other', others]] }),
      inBlocks({
        Web: [['Start', slides]],
        Net: [['Intro', others, { dirPath: 'course/Other' }]],
      }),
      inBlocks({
        Web: [
          ['Begin', edited, web],
          ['Other', others],
        ],
        Net: [],
      }),
    );
    expect(ids).toEqual([
      ['Start', undefined],
      ['Begin (2)', 'web/intro'],
      ['Intro', undefined],
    ]);
    expect(build).toThrow('Only the author knows which of them');
  });

  it('are compared in the block where both lessons end up', async () => {
    const taken: Lesson = ['Begin (2)', others];
    const { ids, copied, build } = await keepBoth(
      inBlocks({ Net: [['Intro', slides]], Web: [taken] }),
      inBlocks({ Net: [['Start', slides, line]], Web: [taken] }),
      inBlocks({ Web: [taken, ['Begin', edited, line]] }),
    );
    expect(ids).toEqual([
      ['Begin (2)', undefined],
      ['Start', 'net/intro'],
      ['Begin (3)', undefined],
    ]);
    expect(copied).toEqual(['Begin (3)']);
    expect(build).not.toThrow();
  });

  it('are free when the line of the copy has no value and its name is taken', async () => {
    const other: Lesson = ['Other', others, { keptId: 'net/intro__2_' }];
    const { ids, build } = await keepBoth(
      net(['Intro', slides], other),
      net(['Start', slides], other),
      net(['Intro', edited, { keptId: null }], other),
    );
    expect(ids).toEqual([
      ['Start', undefined],
      ['Intro (3)', undefined],
      ['Other', 'net/intro__2_'],
    ]);
    expect(build).not.toThrow();
  });

  it('leave what only the author can decide', async () => {
    const old = { keptId: 'net/old' };
    const shared = await keepBoth(
      net(['L', slides], ['K', others]),
      net(['L2', slides], ['K2', others]),
      net(['L3', edited, old], ['K3', { ...others, X: 'edit' }, old]),
    );
    expect(shared.ids.filter(([, id]) => id === 'net/old')).toHaveLength(2);
    expect(shared.build).toThrow('have the same cmi5 id, "net/old"');

    const wrong = { keptId: 'x' };
    const refused = await keepBoth(
      intro,
      net(['Start', slides, wrong]),
      net(['Begin', edited, wrong]),
    );
    expect(refused.ids).toEqual([
      ['Start', 'x'],
      ['Begin (2)', 'x'],
    ]);
    expect(refused.build).toThrow('is not allowed');
  });
});

it('merges an edit into a lesson that only got a new title', async () => {
  const v = (title: string, text: string) => {
    const files = lessons({ L: { S: text } });
    files[path] = String(files[path]).replace('auName: L', 'auName: ' + title);
    return files;
  };
  await eachWay(
    v('L', 's'),
    v('New title', 's'),
    v('L', 'edit'),
    (result, r) => {
      expect(r.items).toEqual([]);
      expect(result()).toEqual(tree(v('New title', 'edit')));
    },
  );
});

it('takes a course as one piece when an empty block has the new name of another', async () => {
  const v = (...blocks: [name: string, aus: unknown[]][]) => ({
    [path]: YAML.stringify({
      courseTitle: 'Birds',
      blocks: blocks.map(([blockName, aus]) => ({ blockName, aus })),
    }),
  });
  const L = [{ auName: 'L', dirPath: 'course/L', slides: [] }];
  const own = v(['Part', []], ['Second', L]);
  const other = v(['Part', L]);
  await eachWay(v(['Second', L]), own, other, (result, r) => {
    expect(kinds(r)).toEqual(['course']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree(other));
  });
  // Blocks that hold lessons can be told apart, so there is no question.
  const K = [{ auName: 'K', dirPath: 'course/K', slides: [] }];
  const full = v(['Part', K], ['Second', L]);
  await eachWay(v(['Second', L]), full, other, (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(result()).toEqual(tree(v(['Part', K], ['Part', L])));
  });
});

it('takes a course as one piece when a file has the name of a folder except for capitals', async () => {
  const v = (names: string[], more: Files = {}) => ({
    [path]: course(Object.fromEntries(names.map((name) => [name, ''])))[path],
    ...Object.fromEntries(names.map((name) => [file(name), name])),
    ...more,
  });
  const own = v(['a', 'Extra.md/b']);
  const slide = v(['a', 'extra']);
  const loose = { [file('extra')]: 'loose' };
  const pair: Files = v(['a', 'Extra.md/b'], loose);
  pair[file('Extra.md/b')] = 'another text';
  for (const other of [slide, v(['a'], loose), pair])
    await eachWay(v(['a']), own, other, (result, r) => {
      expect(kinds(r)).toEqual(['course']);
      expect(result('mine')).toEqual(tree(own));
      expect(result('theirs')).toEqual(tree(other));
    });
});

it('takes a course as one piece when a new file has the name of a removed lesson folder', async () => {
  const L = { auName: 'L', dirPath: 'course/L', slides: [] };
  const v = (aus: unknown[], more: Files = {}) => ({
    [path]: YAML.stringify({
      courseTitle: 'Birds',
      blocks: [{ blockName: 'First', aus }],
    }),
    ...more,
  });
  const own = v([L], { 'course/L/pic': 'pic' });
  const other = v([], { 'course/l': 'loose' });
  await eachWay(v([L]), own, other, (result, r) => {
    expect(kinds(r)).toEqual(['course']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree(other));
  });
});

it('asks about a renamed slide that the other side removed when a new one is equal to it', async () => {
  const v = (...groups: string[][]) =>
    course(
      Object.fromEntries(groups.flat().map((name) => [name, 'same'])),
      {},
      groups,
    );
  for (const own of [v(['new'], ['b', 'more']), v(['new', 'more'], ['b'])])
    await eachWay(v(['a'], ['b']), own, v([], ['b']), (result, r) => {
      expect(kinds(r)).toEqual(['removal']);
      expect(Object.keys(result('mine'))).toContain(file('new'));
      expect(Object.keys(result('theirs'))).not.toContain(file('new'));
      expect(Object.keys(result('theirs'))).toContain(file('more'));
    });
});

it('puts a new slide before another one that both sides added after it', async () => {
  const v = (...names: string[]) =>
    course(Object.fromEntries(names.map((name) => [name, name])));
  await eachWay(v('a'), v('n', 'a'), v('m', 'n', 'a'), (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(slidesOf(result()).map((slide) => slide.slideTitle)).toEqual([
      ...['m', 'n', 'a'],
    ]);
  });
});

it('takes the values of a new slide with it when it is chosen', async () => {
  const own = course({ a: 'a', n: 'one' });
  const other = course({ a: 'a', n: 'two' });
  own[path] = own[path].replace(/unknown: true(?!.*unknown)/s, 'unknown: 2');
  other[path] = other[path].replace(/\n +unknown: true(?!.*unknown)/s, '');
  await eachWay(course({ a: 'a' }), own, other, (result, r) => {
    expect(kinds(r)).toEqual(['slide']);
    expect(slidesOf(result('mine'))[1]).toHaveProperty('unknown', 2);
    expect(slidesOf(result('theirs'))[1]).not.toHaveProperty('unknown');
  });
});

it('takes a course as one piece when each side removed the block that has a lesson for the other', async () => {
  const [K, L, M] = ['K', 'L', 'M'].map((auName) => ({
    ...{ auName, dirPath: 'course/' + auName, slides: [] },
  }));
  const v = (blocks: Record<string, unknown[]>) => ({
    [path]: YAML.stringify({
      courseTitle: 'Birds',
      blocks: Object.entries(blocks).map(([blockName, aus]) => ({
        ...{ blockName, aus },
      })),
    }),
  });
  const own = v({ Second: [M, L] });
  const other = v({ First: [{ ...K, auName: 'New' }, L] });
  await eachWay(v({ First: [K, L], Second: [M] }), own, other, (result, r) => {
    expect(kinds(r)).toEqual(['course']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree(other));
  });
});

it('takes a course as one piece when two blocks with one new name hold the same lesson', async () => {
  const [K, L] = ['K', 'L'].map((auName) => ({
    ...{ auName, dirPath: 'course/' + auName, slides: [] },
  }));
  const v = (...blocks: [name: string, aus: unknown[]][]) => ({
    [path]: YAML.stringify({
      courseTitle: 'Birds',
      blocks: blocks.map(([blockName, aus]) => ({ blockName, aus })),
    }),
  });
  const own = v(['Part', [L]], ['First', [K]]);
  const other = v(['Part', [K, L]]);
  await eachWay(v(['First', [K, L]]), own, other, (result, r) => {
    expect(kinds(r)).toEqual(['course']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree(other));
  });
});

it('gives a slide the file that was there before when both sides changed it', async () => {
  const loose = { 'course/L/Draft.md': 'draft' };
  const own = lessons({ L: { S: 'draft' } });
  own['course/L/Draft.md'] = 'draft';
  delete own['course/L/S.md'];
  own[path] = String(own[path]).replace('L/S.md', 'L/Draft.md');
  const other = lessons({ L: { S: 's' } }, loose);
  other['course/L/New.md'] = 's';
  delete other['course/L/S.md'];
  other[path] = String(other[path]).replace('L/S.md', 'L/New.md');
  await eachWay(lessons({ L: { S: 's' } }, loose), own, other, (result, r) => {
    expect(r.items).toEqual([]);
    expect(result()).toEqual(tree(own));
  });
});

it('keeps one file that each side made a slide of another lesson', async () => {
  const v = (title: string, first: string[], second: string[]) => ({
    ...course({ a: 'a', b: 'b' }, {}, [first, second]),
    [file('draft')]: 'draft',
    [path]: course({ a: '', b: '', draft: '' }, {}, [first, second])[
      path
    ].replace('Lesson 0', title),
  });
  const base = v('Lesson 0', ['a'], ['b']);
  const own = v('Renamed', ['a'], ['b', 'draft']);
  const other = v('Lesson 0', ['a', 'draft'], ['b']);
  await eachWay(base, own, other, (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    const files = result();
    expect(files).toMatchObject({
      [file('draft')]: 'draft',
      [file('draft-2')]: 'draft',
    });
    // The slide in the lesson that nobody renamed keeps the file, whichever side made it.
    expect(slidesOf(files).map((slide) => slide.filepath)).toEqual(
      ['a', 'draft-2', 'b', 'draft'].map(file),
    );
  });
});

it('takes a course that nobody can read as one piece', async () => {
  const own = { ...course({ a: 'own' }), [path]: 'blocks: [' };
  const other = course({ a: 'other', b: 'b' });
  await eachWay(course({ a: 'a' }), own, other, (result, r) => {
    expect(r.items).toMatchObject([
      { kind: 'course', warning: expect.stringMatching(/cannot be read/) },
    ]);
    expect(result('theirs')).toEqual(tree(other));
    const side =
      r.sources.files.mine.get(path)?.length === 9 ? 'mine' : 'theirs';
    expect(r.choose(side)?.get(file('a')) ?? bytes('own')).toEqual(
      bytes('own'),
    );
  });
});

it('leaves two different pictures of one side where they are', async () => {
  const base = lessons({ L: { S: 's' } });
  const pics = { 'course/N/pic': 'new', 'course/L/pic': 'left' };
  const own = lessons({ N: { S: 's' } }, pics);
  await eachWay(base, own, base, (result, r) => {
    expect(r.items).toEqual([]);
    expect(result()).toEqual(tree(own));
  });
});

it('keeps the lab of a lesson when one side edits a slide without one', async () => {
  const v = (text: string, name: string) => {
    const f = course({ a: text });
    const lab = 'rangeosScenarioName: Lab\n        rangeosScenarioUUID: id';
    f[path] = f[path].replace(
      'auName: Lesson 0',
      `auName: ${name}\n        ${lab}`,
    );
    expect(YAML.parse(f[path]).blocks[0].aus[0].rangeosScenarioUUID).toBe('id');
    return f;
  };
  for (const name of ['Lesson 0', 'Renamed'])
    await eachWay(
      v('a', 'Lesson 0'),
      v('a', name),
      v('edit', 'Lesson 0'),
      (result, r) => {
        expect(r.items).toEqual([]);
        expect(result()).toEqual(tree(v('edit', name)));
        expect(r.combined).not.toContainEqual(
          expect.objectContaining({
            title: expect.stringContaining('rangeosScenario'),
          }),
        );
      },
    );
});

it('removes an untouched lesson without a question after a new course title', async () => {
  const all = { L: { S: 's' }, K: { X: 'x' } };
  await eachWay(
    lessons(all),
    lessons(all, {}, 'Trees'),
    lessons({ K: all.K }),
    (result, r) => {
      expect(r.items).toEqual([]);
      expect(result()).toEqual(tree(lessons({ K: all.K }, {}, 'Trees')));
    },
  );
});

for (const [text, loose] of [
  ['s', {}],
  ['edit', {}],
  ['s', { 'course/L/Summary.md': 's' }],
] as const)
  it(`keeps a slide with text ${text} beside a new slide on its new name, ${Object.keys(loose).length} files there before`, async () => {
    await eachWay(
      lessons({ L: { S: 's' } }, loose),
      lessons({ L: { Summary: 's' } }),
      lessons({ L: { S: text, Summary: 'new' } }),
      (result, r) => {
        expect(r.items).toEqual([]);
        const files = result();
        expect(
          slidesOf(files)
            .map((slide) => files[slide.filepath])
            .sort(),
        ).toEqual([text, 'new'].sort());
        expect(files['course/L/S.md']).toBeUndefined();
      },
    );
  });

it('asks once about a file that both sides list as a slide', async () => {
  const loose = { ...course({}), [file('a')]: 'old' };
  await eachWay(
    loose,
    course({ a: 'own' }),
    course({ a: 'other' }),
    (result, r) => {
      expect(r.items).toMatchObject([{ kind: 'slide', base: { text: 'old' } }]);
      expect(result('mine')).toEqual(tree(course({ a: 'own' })));
      expect(result('theirs')).toEqual(tree(course({ a: 'other' })));
    },
  );
  for (const text of ['old', 'edit'])
    await eachWay(
      loose,
      course({ a: 'old' }),
      course({ a: text }),
      (result, r) => {
        expect(r.items).toEqual([]);
        expect(result()).toEqual(tree(course({ a: text })));
        expect(r.combined).toContainEqual(
          expect.objectContaining({
            kind: 'slide',
            change: 'added',
            side: 'both',
          }),
        );
      },
    );
});

it('lists the slides that go with a removed lesson and what was done to them', async () => {
  await eachWay(
    lessons({ L: { A: 'a', B: 'b', C: 'c' }, K: { X: 'x' } }),
    // A new folder of the lesson moves every file, and that is no edit.
    lessons({ N: { A: 'a', B: 'edit', C: 'c', D: 'd' }, K: { X: 'x' } }),
    lessons({ K: { X: 'x', C: 'c' } }),
    (result, r) => {
      const where = { kind: 'slide', course: 'Birds', lesson: 'N' };
      expect(r.items).toEqual([
        expect.objectContaining({
          kind: 'lesson',
          title: 'N, K',
          slides: [
            { ...where, title: 'A', path: 'course/N/A.md', change: undefined },
            { ...where, title: 'B', path: 'course/N/B.md', change: 'edited' },
            { ...where, title: 'D', path: 'course/N/D.md', change: 'added' },
          ],
        }),
      ]);
      expect(result('theirs')).toEqual(
        tree(lessons({ K: { X: 'x', C: 'c' } })),
      );
    },
  );
});

it('lists the slides of every lesson that goes with a removed block', async () => {
  const v = (name: string, text: string) => {
    const files = lessons({ L: { A: 'a' }, K: { X: text } });
    const { blocks, ...course } = YAML.parse(String(files[path]));
    const kept = { blockName: 'Kept', aus: [] };
    const rest = { ...blocks[0], blockName: name, description: text };
    files[path] = YAML.stringify({ ...course, blocks: [kept, rest] });
    return files;
  };
  const gone = {
    [path]: YAML.stringify({
      courseTitle: 'Birds',
      blocks: [{ blockName: 'Kept', aus: [] }],
    }),
  };
  await eachWay(v('First', 'x'), v('First', 'edit'), gone, (result, r) => {
    expect(r.items).toMatchObject([
      {
        kind: 'removal',
        title: 'First',
        slides: [
          { title: 'A', lesson: 'L', change: undefined },
          { title: 'X', lesson: 'K', change: 'edited' },
        ],
      },
    ]);
    expect(result('mine')).toEqual(tree(v('First', 'edit')));
    expect(result('theirs')).toEqual(tree(gone));
  });
});

for (const [name, before, after, later] of [
  ['date', '2026-01-01', '2027-06-30', '2028-01-01'],
  ['tagged date', '!!timestamp 2026-01-01', '!!timestamp 2027-06-30', 'soon'],
  ['set', '!!set {a}', '!!set {b}', '!!set {c}'],
  ['ordered map', '!!omap [a: 1]', '!!omap [a: 2]', '!!omap [a: 3]'],
])
  it(`asks about a course with a value that is a ${name}`, async () => {
    const v = (title: string, due: string) => ({
      ...lessons({ L: { S: 's' } }),
      [path]:
        `%YAML 1.1\n---\ndue: ${due}\n` +
        String(lessons({ L: { S: 's' } }, {}, title)[path]),
    });
    const own = v('Birds', after);
    for (const other of [v('Owls', before), v('Birds', later)])
      await eachWay(v('Birds', before), own, other, (result, r) => {
        expect(kinds(r)).toEqual(['course']);
        expect(result('mine')).toEqual(tree(own));
        expect(result('theirs')).toEqual(tree(other));
      });
    // A change of one side needs no question, and the file stays as it was written.
    await eachWay(v('Birds', before), own, v('Birds', before), (result, r) => {
      expect(r.items).toEqual([]);
      expect(result()).toEqual(tree(own));
    });
  });

/** A course with several blocks. */
function blocks(groups: Record<string, Lessons>) {
  const files: Files = {};
  const list = Object.entries(groups).map(([blockName, group]) => {
    const { [path]: text, ...slides } = lessons(group);
    Object.assign(files, slides);
    return { blockName, aus: YAML.parse(String(text)).blocks[0].aus };
  });
  files[path] = YAML.stringify({ courseTitle: 'Birds', blocks: list });
  return files;
}
const [ownIntro, otherIntro] = [
  { Intro: { Mine: 'mine' } },
  { Intro: { Other: 'other' } },
];
for (const [name, base, own, other] of [
  [
    'a new lesson in a new block',
    blocks({ B: {}, D: one }),
    blocks({ C: ownIntro, D: one }),
    blocks({ B: otherIntro, D: one }),
  ],
  [
    'a new lesson beside one that was there',
    blocks({ B: { K: { X: 'x' } }, D: one }),
    blocks({ C: ownIntro, D: one }),
    blocks({ B: { K: { X: 'x' }, ...otherIntro }, D: one }),
  ],
  [
    'a new lesson in a block that was there',
    blocks({ B: {}, D: one }),
    blocks({ D: { ...one, ...ownIntro } }),
    blocks({ B: otherIntro, D: one }),
  ],
] as const)
  it(`takes a course as one piece when the folder of ${name} is used in a removed block`, async () => {
    await eachWay(base, own, other, (result, r) => {
      expect(kinds(r)).toEqual(['course']);
      expect(removable(r)).toEqual(expect.arrayContaining(['Mine', 'Other']));
      expect(result('mine')).toEqual(tree(own));
      expect(result('theirs')).toEqual(tree(other));
    });
  });

/** Puts the course and all its files into another folder. */
const inFolder = (folder: string, files: Files): Files =>
  Object.fromEntries(
    Object.entries(files).map(([name, text]) => [
      name.replace('course/', folder),
      String(text).replaceAll('course/', folder),
    ]),
  );
for (const [upper, lower] of [
  ['', 'other/'],
  ['x/', 'x/sub/'],
  ['x/', 'x/Sub/'],
]) {
  const [top, low] = [upper, lower].map((folder) => `${folder}RC5.yaml`);
  const v = (text: string, more: Files = {}, value = 'Other') => ({
    ...inFolder(upper, lessons({ L: { S: text } }, {}, 'Root')),
    ...inFolder(lower, lessons({ K: { X: 'x' } }, {}, value)),
    ...more,
  });
  const lowerEdit = {
    [`${lower}K/X.md`]: 'edit',
    [`${lower}K/pic`]: 'new',
  };
  const base = v('s');
  const gone = inFolder(lower, lessons({ K: { X: 'x' } }, {}, 'Other'));

  it(`leaves ${low} alone when ${top} is removed`, async () => {
    const own = v('s', lowerEdit, 'New');
    const { [low]: text } = own;
    await eachWay(base, own, gone, (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(result()).toEqual(tree({ ...gone, ...lowerEdit, [low]: text }));
    });
  });
  for (const isRemoved of [true, false])
    it(`asks about ${top} without ${low} when it is ${isRemoved ? 'removed' : 'broken'}`, async () => {
      const own = v('edit', lowerEdit, 'New');
      const { [low]: text } = own;
      const other: Files = isRemoved ? gone : { ...base, [top]: broken };
      await eachWay(base, own, other, (result, r) => {
        expect(kinds(r)).toEqual(['course']);
        expect(JSON.stringify(r.items[0].covers)).not.toContain(low);
        expect(result('mine')).toEqual(tree(own));
        expect(result('theirs')).toEqual(
          tree({ ...other, ...lowerEdit, [low]: text }),
        );
      });
    });
}

it('leaves the files of a lesson in the folder of another one alone', async () => {
  const v = (text: string, more = {}) =>
    lessons({ One: { S: text }, 'One/Two': { T: 't' } }, more);
  const gone = lessons({ 'One/Two': { T: 't' } });
  const pic = { 'course/One/Two/pic': 'new' };
  await eachWay(v('s'), v('s', pic), gone, (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(result()).toEqual(tree({ ...gone, ...pic }));
  });
  await eachWay(v('s'), v('edit', pic), gone, (result, r) => {
    expect(r.items).toMatchObject([{ kind: 'lesson', title: 'One' }]);
    expect(result('mine')).toEqual(tree(v('edit', pic)));
    expect(result('theirs')).toEqual(tree({ ...gone, ...pic }));
  });
});

const apart = [['a'], ['b']];
for (const [name, base, own, other] of [
  [
    'edited',
    course({ a: 'A', b: 'B' }),
    course({ a: 'B' }),
    course({ a: 'edit', b: 'B' }),
  ],
  [
    'removed',
    course({ a: 'A', b: 'B' }),
    course({ a: 'B' }),
    course({ b: 'B' }),
  ],
  [
    'edited in another lesson',
    course({ a: 'A', b: 'B' }, {}, apart),
    course({ a: 'B' }, {}, [['a'], []]),
    course({ a: 'edit', b: 'B' }, {}, apart),
  ],
] as const)
  it(`asks about the lesson when a slide has the file name of one that the other side ${name}`, async () => {
    await eachWay(base, own, other, (result, r) => {
      expect(kinds(r)).toEqual(['lesson']);
      expect(removable(r)).toContain('b');
      expect(result('mine')).toEqual(tree(own));
      expect(result('theirs')).toEqual(tree(other));
    });
    await eachWay(base, own, base, (result, r) => {
      expect(r.items).toEqual([]);
      expect(result()).toEqual(tree(own));
    });
  });

it('does not take a new slide for one whose text got another file name', async () => {
  const base = lessons({ W: { Swan: 'A' }, D: { Owl: 'B' }, N: {} });
  const own = lessons({ W: {}, D: { Owl: 'B' }, N: { Swan: 'A' } });
  const other = Object.fromEntries(
    Object.entries(
      lessons({ W: { Swan: 'A' }, D: {}, N: { Swan: 'new' } }),
    ).map((entry) =>
      entry.map((part) =>
        String(part).replace('course/W/Swan.md', 'course/D/Owl.md'),
      ),
    ),
  );
  await eachWay(base, own, other, (result, r) => {
    expect(kinds(r)).toEqual(['lesson']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree(other));
  });
});

it('asks about one slide when the text of another one was copied into it', async () => {
  const own = course({ a: 'B', b: 'B' });
  const other = course({ a: 'edit', b: 'B' });
  await eachWay(course({ a: 'A', b: 'B' }), own, other, (result, r) => {
    expect(kinds(r)).toEqual(['slide']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree(other));
  });
});

const sampleCases: [string, Record<string, string>, Record<string, string>][] =
  [
    ['one side makes a new one', {}, { 'new/': 'New' }],
    ['each side makes a new one', { 'my/': 'My' }, { 'new/': 'New' }],
    ['one side gives it a new folder', {}, { 'moved/': 'Sample' }],
  ];
for (const [name, mine, theirs] of sampleCases)
  it(`needs no question when the sample course is gone and ${name}`, async () => {
    const v = (courses: Record<string, string>) =>
      Object.assign(
        { notes: 'notes' },
        ...Object.entries(courses).map(([folder, title]) =>
          inFolder(folder, lessons({ L: { 'Slide 1': 's' } }, {}, title)),
        ),
      );
    const [own, other] = [v(mine), v(theirs)];
    await eachWay(v({ 'sample/': 'Sample' }), own, other, (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(result()).toEqual(tree({ ...own, ...other }));
    });
  });

it('keeps both when a title ends in a number in brackets', async () => {
  const v = (text: string) => lessons({ L: { 'a (2)': text } });
  await eachWay(v('s'), v('own'), v('other'), (result) => {
    const titles = slidesOf(result('both')).map((s) => s.slideTitle);
    expect(titles).toEqual(['a (2)', 'a (2) (2)']);
  });
  const unit = 'Unit (2024)';
  const own = lessons({ [unit]: { S: 'edit' } });
  const other = { ...lessons({ [unit]: {}, K: { S: 's' } }) };
  await eachWay(lessons({ [unit]: { S: 's' }, K: {} }), own, other, (_, r) => {
    expect(r.items[0].options).toContain('both');
    expect(r.choose('both')).not.toBeNull();
  });
});

/** The titles that the questions list, each a slide or lesson that an answer can remove. */
const removable = (r: { items: ReviewItem[] }) =>
  r.items.flatMap((item) => (item.slides ?? []).map((s) => s.title));

it('merges an edit into a slide that was renamed to the place of an unlisted file', async () => {
  const v = (S: string) => ({ ...lessons({ L: { S } }), [file('x')]: 'x' });
  const { 'course/L/S.md': _moved, ...other } = v('s');
  other[path] = String(other[path]).replace('course/L/S.md', file('x'));
  other[file('x')] = 's';
  await eachWay(v('s'), v('edit'), other, (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(result()).toEqual(tree({ ...other, [file('x')]: 'edit' }));
  });
});

describe('names each lesson and slide that an answer can remove', () => {
  it('lists an edited slide that got the file of another one', async () => {
    const rename = (files: Files, from: string, to: string) =>
      Object.fromEntries(
        Object.entries(files).map((entry) =>
          entry.map((part) => String(part).replaceAll(from, to)),
        ),
      );
    const own = lessons({ W: { Swan: 'A' }, D: {} });
    const other = lessons({ W: {}, D: { Quiz: 'edit' } });
    await eachWay(
      lessons({ W: { Swan: 'A' }, D: { Quiz: 'B' } }),
      rename(own, 'course/W', 'course/Lake'),
      rename(other, 'course/D/Quiz.md', 'course/W/Swan.md'),
      (_, r) => {
        expect(kinds(r)).toEqual(['lesson']);
        expect(r.items[0].slides).toContainEqual(
          expect.objectContaining({ title: 'Quiz', change: 'edited' }),
        );
      },
    );
  });
  const v = (S: string) => lessons({ L: { S, T: 't' } });
  it('in a question about a slide', async () => {
    await eachWay(v('s'), v('own'), v('other'), (_, r) => {
      expect(r.items).toMatchObject([
        { kind: 'slide', title: 'S', lesson: 'L', course: 'Birds' },
      ]);
    });
    await eachWay(v('s'), v('own'), lessons({ L: { T: 't' } }), (_, r) => {
      expect(r.items).toMatchObject([
        { kind: 'removal', title: 'S', lesson: 'L', course: 'Birds' },
      ]);
    });
  });
  it('in a question about a lesson', async () => {
    // Both have the lesson, and each has a slide in it that the other one lacks.
    const own = lessons({ N: { S: 's', Mine: 'mine' } });
    const other = lessons({ L: { S: 's', Other: 'other' } });
    await eachWay(lessons(one), own, other, (_, r) => {
      expect(r.items).toMatchObject([{ kind: 'lesson' }]);
      expect(removable(r).sort()).toEqual(['Mine', 'Other']);
    });
    // Two new lessons in one folder are two lessons, also when their slides share a name.
    const titled = (title: string, text: string) => {
      const files = lessons({ ...one, N: { 'Slide 1': text } });
      files[path] = String(files[path]).replace(
        'auName: N',
        'auName: ' + title,
      );
      return files;
    };
    const [first, second] = [titled('First', 'own'), titled('Second', 'other')];
    for (const [a, b] of [
      [first, second],
      [
        { ...first, 'course/N/pic': '1' },
        { ...second, 'course/N/pic': '2' },
      ],
    ])
      await eachWay(lessons(one), a, b, (_, r) => {
        const text = JSON.stringify(
          r.items.map(({ covers: _covers, id: _id, ...item }) => item),
        );
        for (const title of ['First', 'Second']) expect(text).toContain(title);
      });
  });
  it('in a question about a lesson with a new slide that has an old title', async () => {
    const own = lessons({ N: { 'Slide 1': 'new' } });
    const other = lessons({ L: { 'Slide 1': 'edit' } });
    const base = lessons({ L: { 'Slide 1': 's' } });
    await eachWay(base, own, other, (_, r) => {
      expect(r.items).toMatchObject([{ kind: 'lesson' }]);
      const listed = r.items[0].slides?.map((slide) => slide.path);
      expect(listed).toEqual(['course/N/Slide 1.md']);
    });
  });
  it('in a question about a removed block', async () => {
    const base = blocks({ B: { L: { S: 's' }, Empty: {} }, D: {} });
    const own = blocks({ B: { L: { S: 'edit' }, Empty: {} }, D: {} });
    await eachWay(base, own, blocks({ D: {} }), (_, r) => {
      expect(r.items).toMatchObject([
        {
          kind: 'removal',
          title: 'B',
          slides: [
            { kind: 'slide', title: 'S', lesson: 'L', change: 'edited' },
            { kind: 'lesson', title: 'Empty', change: undefined },
          ],
        },
      ]);
    });
    // A slide of the block was moved to a new lesson elsewhere, which goes with it.
    const moved = blocks({ B: { L: {} }, D: { New: { Mine: 'm', S: 's' } } });
    const start = blocks({ B: { L: { S: 's' } }, D: {} });
    await eachWay(start, moved, blocks({ D: {} }), (_, r) => {
      expect(r.items).toMatchObject([{ kind: 'removal', title: 'B' }]);
      expect(removable(r).sort()).toEqual(['L', 'Mine', 'S']);
    });
  });
  it('in a question about a course', async () => {
    const own = { ...lessons({ L: { S: 's', Mine: 'm' } }), [path]: broken };
    const other = lessons({ L: { S: 'edit' }, Empty: {} });
    await eachWay(lessons(one), own, other, (_, r) => {
      expect(r.items).toMatchObject([{ kind: 'course', title: 'Birds' }]);
      // The slides of a course that cannot be read have no title, so their files are listed.
      expect(removable(r).sort()).toEqual(['Empty', 'S', 'course/L/Mine.md']);
    });
  });
  it('in a question about a course whose slides are only listed by one side', async () => {
    const v = (title: string, ...names: string[]) => {
      const files = lessons({ L: { S: 's', T: 't' } });
      const { blocks } = YAML.parse(String(files[path]));
      const [{ aus }] = blocks;
      const slides = aus[0].slides.filter((s: Listed) =>
        names.includes(s.slideTitle),
      );
      aus[0].slides = slides;
      files[path] =
        `courseTitle: ${title}\ndue: !!set {a}\n` + YAML.stringify({ blocks });
      return files;
    };
    await eachWay(
      v('Birds', 'S'),
      v('Birds', 'S', 'T'),
      v('Owls', 'S'),
      (_, r) => {
        expect(r.items).toMatchObject([{ kind: 'course' }]);
        expect(removable(r)).toEqual(['course/L/T.md']);
      },
    );
    // Two new slides on one path are two, so both are listed.
    const add = (text: string) => ({
      ...v('Birds', 'S', 'T'),
      ...{ 'course/L/T.md': text },
    });
    const { 'course/L/T.md': _added, ...base } = v('Birds', 'S');
    await eachWay(base, add('own'), add('other'), (_, r) => {
      expect(removable(r)).toEqual(['course/L/T.md', 'course/L/T.md']);
    });
  });
  it('and lists nothing where an answer removes none', async () => {
    const value = (author: string, ...names: string[]) => ({
      ...course({ a: 'a', b: 'b', c: 'c' }, { author }, [names]),
      pic: author,
    });
    const own = value('own', 'b', 'a', 'c');
    const other = value('other', 'a', 'c', 'b');
    await eachWay(value('x', 'a', 'b', 'c'), own, other, (result, r) => {
      expect(kinds(r).sort()).toEqual(['field', 'file', 'order']);
      expect(removable(r)).toEqual([]);
      for (const choice of ['mine', 'theirs'] as const)
        expect(slidesOf(result(choice, choice, choice))).toHaveLength(3);
    });
  });
});

it('goes on when a new slide has the title of one whose text got another file name', async () => {
  const base = lessons({ W: { Swan: 'A', T: 't' }, D: { Owl: 'B' } });
  const other = Object.fromEntries(
    Object.entries(
      lessons({ N: { Swan: 'new' }, W: { S: 'A', T: 't' }, D: {} }),
    ).map((entry) =>
      entry.map((part) =>
        part
          .toString()
          .replace('slideTitle: S\n', 'slideTitle: Swan\n')
          .replace('course/W/S.md', 'course/D/Owl.md'),
      ),
    ),
  );
  await eachWay(base, lessons({ D: { Owl: 'B' } }), other, (result, r) => {
    expect(kinds(r)).toEqual(['lesson']);
    expect(result('theirs')).toEqual(tree(other));
    expect(result('mine')).toEqual(
      tree(lessons({ N: { Swan: 'new' }, D: { Owl: 'B' } })),
    );
  });
});

it('takes no new slide for a removed one when two have its title', async () => {
  const same = (files: Files) => ({
    ...files,
    [path]: String(files[path]).replace('slideTitle: S2', 'slideTitle: Swan'),
  });
  const own = same(lessons({ Sea: { Swan: 'new' }, N: { S2: 'draft' } }));
  const kept = { W: { Swan: 'A' }, N: {} };
  const other = lessons({ ...kept, Sea: { Rook: 'other' } });
  await eachWay(lessons(kept), own, other, (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(Object.keys(result()).sort()).toEqual([
      'course/N/S2.md',
      path,
      'course/Sea/Rook.md',
      'course/Sea/Swan.md',
    ]);
  });
});

it('finds a renamed block by the lesson that it still has', async () => {
  const at = (lesson: string, ...titles: string[]) => ({
    ...{ auName: lesson, dirPath: 'course/' + lesson },
    slides: titles.map((title) => ({
      slideTitle: title,
      filepath: `course/${lesson}/${title}.md`,
    })),
  });
  const v = (blocks: Record<string, ReturnType<typeof at>[]>): Files => {
    const list = Object.entries(blocks);
    const slides = list.flatMap(([, aus]) => aus.flatMap((au) => au.slides));
    return {
      [path]: YAML.stringify({
        courseTitle: 'Birds',
        blocks: list.map(([blockName, aus]) => ({ blockName, aus })),
      }),
      ...Object.fromEntries(slides.map((s) => [s.filepath, s.filepath])),
    };
  };
  const first = [at('Water', 'Swan', 'Duck')];
  const own = v({ Start: [at('Night'), at('Sea', 'Swan')] });
  const other = v({ First: first, Second: [at('Sea', 'Jay'), at('Night')] });
  await eachWay(
    v({ First: first, Second: [at('Night')] }),
    own,
    other,
    (result, r) => {
      expect(kinds(r)).toEqual(['lesson']);
      const has = (choice: Decision['choice'], name: string) =>
        expect(Object.keys(result(choice))).toContain(name);
      has('mine', 'course/Sea/Swan.md');
      has('theirs', 'course/Sea/Jay.md');
    },
  );
  // A block that was split in two is neither of them, also when one got more of it.
  const [water, sky, woods] = [
    at('Water', 'S'),
    at('Sky', 'C'),
    at('Woods', 'O'),
  ];
  const rest = { Second: [at('Night')] };
  for (const more of [[], [sky]])
    await eachWay(
      v({ First: [water, ...more, woods], ...rest }),
      v({ Third: [water, ...more], Start: [woods], ...rest }),
      v(rest),
      (result, r) => {
        const all = r.items.map(() => 'mine' as const);
        expect(Object.keys(result(...all))).toContain('course/Water/S.md');
        const none = r.items.map(() => 'theirs' as const);
        expect(Object.keys(result(...none))).toEqual([path]);
      },
    );
});

describe('empty values that the app adds to an older course', () => {
  type Values = Record<string, unknown>;
  /** Changes the values of all lessons and slides in the course file. */
  function set(files: Files, inLesson: Values, inSlide: Values = {}): Files {
    const { courseTitle, blocks } = YAML.parse(String(files[path]));
    for (const { aus } of blocks)
      for (const au of aus) {
        Object.assign(au, inLesson);
        for (const slide of au.slides) Object.assign(slide, inSlide);
      }
    return { ...files, [path]: YAML.stringify({ courseTitle, blocks }) };
  }
  const saved = (files: Files) =>
    set(files, { ksats: [], teamSSOEnabled: false }, { content: '' });
  const old = (T = 't') => lessons({ L: { S: 's', T }, W: { U: 'u' } });

  it('asks nothing when one side only saved and the other changed a slide', async () => {
    await eachWay(old(), saved(old()), old('edit'), (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(r.combined).toMatchObject([{ change: 'edited', title: 'T' }]);
      expect(result()).toEqual(tree(saved(old('edit'))));
    });
  });
  it('asks only about the slide that both sides changed', async () => {
    await eachWay(old(), saved(old('own')), old('other'), (result, r) => {
      expect(kinds(r)).toEqual(['slide']);
      expect(result('mine')).toEqual(tree(saved(old('own'))));
      expect(result('theirs')).toEqual(tree(saved(old('other'))));
    });
  });
  it('removes a lesson that the other side only saved', async () => {
    const own = lessons({ L: { S: 's', T: 't' } });
    await eachWay(old(), own, saved(old()), (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(result()).toEqual(tree(saved(own)));
    });
  });
  it.each([
    [{ ksats: [{ title: 'Birds' }] }, {}],
    [{ teamSSOEnabled: true }, {}],
    [{}, { content: 'text' }],
  ])('keeps the real value of one side: %j %j', async (inLesson, inSlide) => {
    const real = (files: Files) => set(files, inLesson, inSlide);
    const own = real(saved(old()));
    for (const other of [old('edit'), saved(old('edit'))])
      await eachWay(old(), own, other, (result, r) => {
        expect(r).toMatchObject({ items: [], refusals: [] });
        expect(result()).toEqual(tree(real(saved(old('edit')))));
      });
    // A side without the value changed nothing when the value was empty before.
    await eachWay(saved(old()), real(old()), old(), (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      expect(result()[path]).toMatchObject(tree(real(old()))[path] as object);
    });
  });
  it('keeps missing and empty apart for every other value', async () => {
    for (const value of [{ description: '' }, { content: '' }, { moveOn: [] }])
      await eachWay(
        old(),
        set(old(), value),
        set(old(), Object.fromEntries(Object.keys(value).map((k) => [k, 'x']))),
        (_, r) => expect(kinds(r)).toEqual(['field', 'field']),
      );
  });
});

const three = {
  Water: { 'Slide 1': 'w' },
  Land: { 'Slide 1': 'l' },
};
const keep = { Keep: { 'Slide 1': 'k' } };
const [first, second] = ['One', 'Two'].map((name) => ({
  [name]: { 'Slide 1': 'new ' + name },
}));
/** Gives the lessons "Land" and "Water" one title. Their folders tell them apart. */
const titled = (files: Files) => ({
  ...files,
  [path]: String(files[path]).replace(
    /auName: (Water|Land|One)$/gm,
    'auName: Unit',
  ),
});
const pairs = (...lists: string[][]) =>
  lessons(
    Object.fromEntries(
      lists.map((list, i) => [
        'Lesson ' + i,
        Object.fromEntries(list.map((title) => [title, title + i])),
      ]),
    ),
  );
for (const [name, base, own, other, merged] of [
  [
    'both removed two lessons and one side added one',
    lessons({ ...three, ...keep }),
    lessons(keep),
    lessons({ ...keep, ...first }),
    lessons({ ...keep, ...first }),
  ],
  [
    'one side removed two lessons and added one, and the other removed one of them',
    lessons({ ...three, ...keep }),
    lessons({ ...keep, ...first }),
    lessons({ Land: three.Land, ...keep }),
    lessons({ ...keep, ...first }),
  ],
  [
    'both removed a block with two lessons and one side added a lesson elsewhere',
    blocks({ B: three, D: keep }),
    blocks({ D: keep }),
    blocks({ D: { ...keep, ...first } }),
    blocks({ D: { ...keep, ...first } }),
  ],
  [
    'both removed two lessons and each side added one',
    lessons({ ...three, ...keep }),
    lessons({ ...keep, ...second }),
    lessons({ ...keep, ...first }),
    { ...lessons({ ...keep, ...first }), ...lessons({ ...keep, ...second }) },
  ],
  [
    'both removed a slide from two lessons and one side added one with its title',
    pairs(['Slide 1', 'Slide 2'], ['Slide 1', 'Slide 2'], ['Slide 1']),
    pairs(['Slide 1'], ['Slide 1'], ['Slide 1']),
    pairs(['Slide 1'], ['Slide 1'], ['Slide 1', 'Slide 2']),
    pairs(['Slide 1'], ['Slide 1'], ['Slide 1', 'Slide 2']),
  ],
  [
    'both removed a slide and one side added one with its title and a number',
    pairs(['Slide 1', 'Slide 2']),
    pairs(['Slide 2']),
    pairs(['Slide 2', 'Slide 1 (2)']),
    pairs(['Slide 2', 'Slide 1 (2)']),
  ],
  [
    'both removed two lessons with one title and one side added a third',
    titled(lessons({ ...three, ...keep })),
    lessons(keep),
    titled(lessons({ ...keep, ...first })),
    titled(lessons({ ...keep, ...first })),
  ],
] as const)
  it(`needs no question when ${name}`, async () => {
    await eachWay(base, own, other, (result, r) => {
      expect(r).toMatchObject({ items: [], refusals: [] });
      const { [path]: _course, ...files } = result();
      const { [path]: _merged, ...expected } = tree(merged);
      expect(files).toEqual(expected);
      expect(
        slidesOf(result())
          .map((slide) => slide.filepath)
          .sort(),
      ).toEqual(Object.keys(expected).sort());
    });
  });

it('tells a slide with a new file from a new one with its title and a number', async () => {
  const v = (title: string, name: string, text: string, more: Files = {}) => {
    const { [path]: course, ...files } = lessons({
      L: { [name]: text, ...(more['a (2)'] && { 'a (2)': 'two' }) },
    });
    return {
      ...files,
      [path]: String(course).replace(
        `slideTitle: ${name}\n`,
        `slideTitle: ${title}\n`,
      ),
    };
  };
  const own = v('a', 'other', 'edit', { 'a (2)': 'two' });
  await eachWay(v('a', 'a', 's'), own, v('b', 'a', 's'), (result, r) => {
    expect(r).toMatchObject({ items: [], refusals: [] });
    expect(slidesOf(result()).map((s) => [s.slideTitle, s.filepath])).toEqual([
      ['b', 'course/L/other.md'],
      ['a (2)', 'course/L/a-2.md'],
    ]);
    expect(result()).toMatchObject({ 'course/L/other.md': 'edit' });
  });
});

// A folder in capitals comes before the course file, and any other one after it.
describe.each(['one', 'One'])(
  'a course below the folder %s of a lesson',
  (top) => {
    const folder = `course/${top}/deep/`;
    const deep = (text: string, more: Files = {}, title = 'Deep') => ({
      ...inFolder(folder, lessons({ L: { D: text } }, {}, title)),
      ...more,
    });
    const v = (text: string | undefined, low: Files, name = top) => ({
      ...lessons({ ...(text && { [name]: { S: text } }), ...keep }),
      ...low,
    });
    const low = deep('d');
    for (const [name, edits] of [
      ['an edited slide', deep('edit')],
      ['a new picture', deep('d', { [folder + 'L/pic']: 'new' })],
      ['a new value', deep('d', {}, 'New')],
      [
        'a new slide',
        inFolder(folder, lessons({ L: { D: 'd', New: 'new' } }, {}, 'Deep')),
      ],
    ] as const)
      for (const [change, other] of [
        ['removed', v(undefined, low)],
        ['gave another folder', v('s', low, 'Uno')],
      ] as const) {
        it(`keeps ${name} there when the other side ${change} the lesson`, async () => {
          const { [path]: course, ...files } = other;
          const kept = { ...files, ...edits, [path]: course };
          await eachWay(v('s', low), v('edit', edits), other, (result, r) => {
            expect(kinds(r)).toEqual(['lesson']);
            expect(JSON.stringify(r.items[0].covers)).not.toContain(folder);
            expect(result('mine')).toEqual(tree(v('edit', edits)));
            expect(result('theirs')).toEqual(tree(kept));
          });
          // Nothing in the lesson itself was changed, so there is nothing to ask.
          await eachWay(v('s', low), v('s', edits), other, (result, r) => {
            expect(r).toMatchObject({ items: [], refusals: [] });
            expect(result()).toEqual(tree(kept));
          });
        });
      }
  },
);
