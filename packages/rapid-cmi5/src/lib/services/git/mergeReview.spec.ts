import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import * as YAML from 'yaml';
import { outline, manifest } from './courseComparison';
import type { Decision } from './mergeReview';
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

it('replaces only the chosen question in its own quiz including feedback and the key', async () => {
  const slide = (one: string, two: string) =>
    '\ufeff# Title  \r\n' + quiz('A', q) + '\r\n' + quiz('B', one, two);
  const original = question('q2', 'Two');
  const mine = question('q1', 'My "prompt"');
  const other = question('q1', 'One', 'new');
  const extra = '  trailing text';
  const r = await history(
    course({ a: slide(q, original) }),
    course({ a: slide(mine, original) }),
    course({ a: slide(other, original) + extra }),
  );
  expect(r.items).toMatchObject([
    { kind: 'question', mine: { text: mine }, theirs: { text: other } },
  ]);
  expect(r.choose('mine')?.get(file('a'))).toEqual(
    bytes(slide(mine, original) + extra),
  );
  expect(r.choose('theirs')?.get(file('a'))).toEqual(
    bytes(slide(other, original) + extra),
  );
});

it('keeps questions together when both sides also edited other parts', async () => {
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
  expect(r.items.map((i) => i.kind)).toEqual(['slide']);
  expect(r.items[0]).toMatchObject({
    mine: { title: 'a', lesson: 'Lesson 1' },
    theirs: { title: 'a', lesson: 'Lesson 2' },
  });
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
  expect(r.items).toMatchObject([{ kind: 'field' }]);
  expect(r.choose('theirs')?.get(path)).toEqual(bytes(rename('other')[path]));
  expect(r.choose('theirs')?.get('course/other/a.md')).toEqual(bytes('one'));
});

it('restores the lesson when keeping an edited slide after a lesson removal', async () => {
  const r = await history(
    course({ a: 'base' }),
    course({}, {}, []),
    course({ a: 'edit' }),
  );
  expect(r.items).toMatchObject([{ kind: 'removal' }]);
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

it('stops before a renamed slide can replace another file', async () => {
  await expect(
    history(course({ a: 'base' }), course({ b: 'base' }), {
      ...course({ a: 'base' }),
      [file('b')]: 'notes',
    }),
  ).rejects.toThrow('Conflicting slide path');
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

for (const add of [true, false])
  it(
    'reviews a shared rename destination with ' +
      (add ? 'an addition' : 'an edit'),
    async () => {
      const r = await history(
        course({ a: 'a' }),
        course({ b: 'a' }),
        course(add ? { a: 'a', b: 'new' } : { b: 'new' }),
      );
      expect(r.items.map((i) => i.kind)).toEqual(['slide']);
      expect(r.choose('both')?.get(file('b-2'))).toEqual(bytes('new'));
    },
  );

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
      expect(r.items).toMatchObject([{ kind: 'removal' }]);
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

it('uses the chosen slides to set and list the lesson scenario', async () => {
  const v = (name: string) => {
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
  const result = review(r.sources, [{ id: r.items[0].id, choice: 'theirs' }]);
  const lesson = YAML.parse(decode(result.target?.get(path))).blocks[0].aus[0];
  expect(lesson).toMatchObject({
    rangeosScenarioName: 'other',
    rangeosScenarioUUID: 'other',
    promptClassId: true,
    teamSSOEnabled: true,
    ksats: [{ title: 'other' }],
  });
  expect(result.combined).toContainEqual(
    expect.objectContaining({ kind: 'lesson', change: 'field' }),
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

it('moves added slides and pictures into a renamed lesson', async () => {
  const r = await history(rename('old'), rename('new'), rename('old', true));
  expect(r.target?.get('course/new/img/pic')).toEqual(bytes('picture'));
  expect(r.target?.get('course/new/c.md')).toEqual(bytes('three'));
  expect(decode(r.target?.get(path))).toContain('course/new/c.md');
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
const tree = (files: Files) =>
  Object.fromEntries(
    Object.entries(files).map(([name, data]) => {
      const value = typeof data === 'string' ? data : decode(data);
      return [name, manifest(name) ? YAML.parse(value) : value];
    }),
  );
const kinds = (r: { items: { kind: string }[] }) => r.items.map((i) => i.kind);

it('keeps an edit to a slide that was moved out of a removed lesson', async () => {
  await eachWay(
    lessons({ L: { S: 'old', T: 't' }, K: { X: 'x' } }),
    lessons({ L: { S: 'edit', T: 't' }, K: { X: 'x' } }),
    lessons({ K: { X: 'x', S: 'old' } }),
    (result, r) => {
      expect(kinds(r)).toEqual(['removal']);
      expect(result('theirs')).toEqual(
        tree(lessons({ K: { X: 'x', S: 'edit' } })),
      );
      expect(result('mine')).toEqual(
        tree(lessons({ L: { T: 't' }, K: { X: 'x', S: 'edit' } })),
      );
    },
  );
});

it('leaves a slide in its lesson when the lesson it was moved to is removed', async () => {
  await eachWay(
    lessons({ L: { S: 's' }, K: { X: 'x', A: 'a' } }),
    lessons({ K: { X: 'x', A: 'edit' } }),
    lessons({ L: { S: 's', A: 'a' }, K: { X: 'x' } }),
    (result, r) => {
      expect(kinds(r)).toEqual(['removal']);
      expect(result('mine')).toEqual(
        tree(lessons({ K: { X: 'x', A: 'edit' } })),
      );
    },
  );
});

for (const text of ['old', 'edit'])
  it(
    'keeps a slide with ' + text + ' text when both of its lessons are removed',
    async () => {
      const mine = lessons({ L: { S: text } });
      await eachWay(
        lessons({ L: { S: 'old' }, K: { X: 'x' } }),
        mine,
        lessons({ K: { X: 'x', S: 'old' } }),
        (result, r, swap) => {
          const choices = r.items.map((i) => {
            expect(i.kind).toBe('removal');
            return i.title === 'K' ? 'mine' : 'theirs';
          });
          expect(result(...choices)).toEqual(tree(mine));
          const { combined } = review(
            r.sources,
            r.items.map(({ id }, i) => ({ id, choice: swap(choices[i]) })),
          );
          expect(combined).not.toContainEqual(
            expect.objectContaining({ title: 'L', change: 'removed' }),
          );
        },
      );
    },
  );

it('puts both versions of a slide in the lesson that is left', async () => {
  const text = (name: string, id = 'A') => name + '\n' + quiz(id, q);
  await eachWay(
    lessons({ L: { S: text('old') }, K: { X: 'x' } }),
    lessons({ L: { S: text('own') }, K: { X: 'x' } }),
    lessons({ K: { X: 'x', S: text('other') } }),
    (result, r, swap) => {
      expect(kinds(r)).toEqual(['removal', 'slide']);
      const names =
        swap('mine') === 'mine' ? ['own', 'other'] : ['other', 'own'];
      const S = text(names[0]);
      const copy = text(names[1], 'A-2');
      expect(result('theirs', 'both')).toEqual(
        tree(lessons({ K: { X: 'x', S, 'S (2)': copy } })),
      );
    },
  );
});

it('gives a slide a free name when its renamed lesson has that file', async () => {
  await eachWay(
    lessons({ L: { S: 's' } }),
    lessons({ N: { S: 's', Summary: 'own' } }),
    lessons({ L: { S: 's', Summary: 'other' } }),
    (result, r) => {
      expect(r.items).toEqual([]);
      const files = result();
      expect(files).toMatchObject({
        'course/N/Summary.md': 'own',
        'course/N/Summary-2.md': 'other',
      });
      expect(Object.keys(files)).toHaveLength(4);
      const { slides } = YAML.parse(decode(r.target?.get(path))).blocks[0]
        .aus[0];
      expect(
        slides.map((s: { filepath: string }) => s.filepath).sort(),
      ).toEqual(
        ['S', 'Summary', 'Summary-2']
          .map((n) => 'course/N/' + n + '.md')
          .sort(),
      );
    },
  );
});

it('shares an equal picture in a renamed lesson and asks about a different one', async () => {
  const base = lessons({ L: { S: 's' } });
  const own = lessons({ N: { S: 's' } }, { 'course/N/pic': 'own' });
  const other = (pic: string) =>
    lessons({ L: { S: 's' } }, { 'course/L/pic': pic });
  await eachWay(base, own, other('own'), (result, r) => {
    expect(r.items).toEqual([]);
    expect(result()).toEqual(tree(own));
    expect(r.combined.filter((c) => c.kind === 'file')).toMatchObject([
      { path: 'course/N/pic', change: 'added', side: 'both' },
    ]);
  });
  await eachWay(base, own, other('other'), (result, r) => {
    expect(kinds(r)).toEqual(['file']);
    expect(result('mine')).toEqual(tree(own));
    expect(result('theirs')).toEqual(tree({ ...own, 'course/N/pic': 'other' }));
  });
  const used = { 'course/N/pic': 'own' };
  await eachWay(
    { ...base, ...used },
    own,
    { ...other('other'), ...used },
    (result, r) => {
      expect(kinds(r)).toEqual(['file']);
      expect(result('mine')).toEqual(tree(own));
    },
  );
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

it('joins equal new names of a slide when one side renamed the lesson', async () => {
  const other = lessons({ N: { Summary: 's', T: 't' } });
  await eachWay(
    lessons({ L: { S: 's', T: 't' } }),
    lessons({ L: { Summary: 's', T: 't' } }),
    other,
    (result, r) => {
      expect(r.items).toEqual([]);
      expect(result()).toEqual(tree(other));
    },
  );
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

for (const text of ['s', 'edit'])
  it(
    'keeps a slide with text ' + text + ' next to a chosen new slide',
    async () => {
      const other = lessons({ L: { S: text, Summary: 'new' } });
      await eachWay(
        lessons({ L: { S: 's' } }),
        lessons({ L: { Summary: 's' } }),
        other,
        (result, r, swap) => {
          const at = r.items.findIndex((i) => i.kind === 'slide');
          const { items, target } = review(r.sources, [
            { id: r.items[at].id, choice: swap('theirs') },
          ]);
          expect(kinds({ items })).toEqual(['slide']);
          expect(target?.get('course/L/S.md') === null).toBe(false);
          if (text === 'edit') return;
          expect(result('theirs')).toEqual(tree(other));
          expect(result('mine')).toEqual(
            tree(lessons({ L: { Summary: 's' } })),
          );
          expect(result('both')['course/L/S.md']).toBeUndefined();
        },
      );
    },
  );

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
