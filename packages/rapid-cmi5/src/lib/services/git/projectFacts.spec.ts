import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { GitFS } from '../storage/fileSystem';
import { fsType, getRepoPath } from '../storage/repository';
import { getGitDirectory } from './gitMetadata';
import { GitOperations } from './gitOperations';
import { pushRefusal } from './projectFacts';

const repo = { repoName: 'history', fileSystemType: fsType.localFileSystem };
const dir = getRepoPath(repo);
const gitdir = getGitDirectory(dir);
const branch = 'work/slides';
const ref = 'refs/remotes/origin/' + branch;

async function history() {
  const fs = createFsFromVolume(new Volume());
  const project = { fs, dir, gitdir };
  const storage = new GitFS(false);
  storage.fs = fs;
  const operations = new GitOperations(storage);
  await git.init({ ...project, defaultBranch: branch });
  await git.addRemote({
    ...project,
    remote: 'origin',
    url: 'https://example.com/course.git',
  });
  const commit = (message: string, timestamp: number, ...parent: string[]) =>
    git.commit({
      ...project,
      message,
      parent,
      author: { name: 'Author', email: 'author@example.com', timestamp },
    });
  const track = (value: string) =>
    git.writeRef({ ...project, ref, value, force: true });
  const count = async () => (await operations.gitFacts(repo)).unpushed;
  return { project, operations, commit, track, count };
}

it('counts local commits after fetching a different line of work', async () => {
  const { commit, track, count } = await history();
  const base = await commit('Base', 1);
  await track(await commit('Theirs', 4, base));
  const first = await commit('First', 2, base);
  await commit('Second', 3, first);
  expect(await count()).toMatchObject({ value: 2 });
});

it('includes both local parents below a merge even when the remote tip is newer', async () => {
  const { commit, track, count } = await history();
  const base = await commit('Base', 1);
  const theirs = await commit('Theirs', 4, base);
  await track(theirs);
  const first = await commit('First', 2, base);
  const second = await commit('Second', 3, first);
  await commit('Merge', 5, second, theirs);
  expect(await count()).toMatchObject({ value: 3 });
});

it('counts nothing when the remote already contains the local tip', async () => {
  const { commit, track, count, project } = await history();
  const base = await commit('Base', 1);
  await track(await commit('Theirs', 2, base));
  await git.writeRef({
    ...project,
    ref: 'refs/heads/' + branch,
    value: base,
    force: true,
  });
  expect(await count()).toMatchObject({ value: 0 });
});

it('does not count an unreadable remote history as missing on the remote', async () => {
  const { commit, track, count } = await history();
  await commit('First', 1);
  await track('f'.repeat(40));
  expect(await count()).toMatchObject({ kind: 'unknown' });
});

it('distinguishes an unreadable tracking ref from an absent remote', async () => {
  const { commit, track, count, project } = await history();
  await track(await commit('First', 1));
  project.fs.writeFileSync(gitdir + '/' + ref, 'broken');
  expect(await count()).toMatchObject({ kind: 'unknown' });
});

it('does not count beyond a shallow boundary', async () => {
  const { commit, track, count, project } = await history();
  const base = await commit('First', 1);
  await track(base);
  const tip = await commit('Shallow', 2, base);
  project.fs.writeFileSync(gitdir + '/shallow', tip + '\n');
  expect(await count()).toMatchObject({ kind: 'unknown' });
});

it('checks the first commit and an absent tracking ref independently', async () => {
  const { operations, commit } = await history();
  expect(await operations.gitFacts(repo)).toMatchObject({
    remote: { kind: 'known', value: true },
    committed: { kind: 'known', value: null },
    unpushed: { kind: 'known', value: 0 },
  });
  const first = await commit('First', 1);
  expect(await operations.gitFacts(repo)).toMatchObject({
    committed: { kind: 'known', value: first },
    unpushed: {
      kind: 'unknown',
      code: 'noPushConfirmed',
      reason: expect.any(String),
    },
  });
});

it('does not treat missing remote settings as a project without a remote', async () => {
  const { project, operations, commit } = await history();
  const first = await commit('First', 1);
  project.fs.unlinkSync(gitdir + '/config');
  expect(await operations.gitFacts(repo)).toMatchObject({
    committed: { kind: 'known', value: first },
    remote: { kind: 'unknown' },
    unpushed: { kind: 'unknown' },
  });
});

it('does not report a missing HEAD as an empty history', async () => {
  const { project, operations } = await history();
  project.fs.unlinkSync(gitdir + '/HEAD');
  expect(await operations.gitFacts(repo)).toMatchObject({
    committed: { kind: 'unknown' },
    unpushed: { kind: 'unknown' },
    remote: { kind: 'known', value: true },
  });
});

it('finds the configured target in packed refs after a shallow clone', async () => {
  const { project, commit, count } = await history();
  const first = await commit('First', 1);
  const tip = await commit('Shallow', 2, first);
  project.fs.writeFileSync(gitdir + '/shallow', tip + '\n');
  project.fs.writeFileSync(
    gitdir + '/packed-refs',
    tip + ' refs/remotes/origin/main\n',
  );
  await git.setConfig({
    ...project,
    path: 'branch.' + branch + '.merge',
    value: 'refs/heads/main',
  });
  expect(await count()).toMatchObject({ value: 0 });
  await commit('Local', 3, tip);
  expect(await count()).toMatchObject({ value: 1 });
});

it('counts each commit once even when parents share an ancestor with a later timestamp', async () => {
  const { commit, track, count } = await history();
  const base = await commit('Base', 1);
  await track(base);
  const shared = await commit('Shared', 6, base);
  const a = await commit('One', 2, shared);
  const b = await commit('Two', 3, shared);
  await commit('Join', 4, a, b);
  expect(await count()).toMatchObject({ value: 4 });
});

it('rejects a history with a missing object and reads it again after repair', async () => {
  const { operations, commit, project, track } = await history();
  const first = await commit('First', 1);
  await track(first);
  await commit('Second', 2, first);
  const file = gitdir + '/objects/' + first.slice(0, 2) + '/' + first.slice(2);
  const original = project.fs.readFileSync(file);
  project.fs.unlinkSync(file);
  await expect(operations.gitCommits(repo)).rejects.toThrow();
  expect(await operations.gitFacts(repo)).toMatchObject({
    unpushed: { kind: 'unknown' },
    remote: { kind: 'known', value: true },
  });
  project.fs.writeFileSync(file, original);
  expect(await operations.gitCommits(repo)).toHaveLength(2);
  expect((await operations.gitFacts(repo)).unpushed).toMatchObject({
    kind: 'known',
    value: 1,
  });
});

it.each([
  ['remote.pushDefault', false],
  ['branch.' + branch + '.pushRemote', false],
  ['branch.' + branch + '.remote', true],
])(
  'counts against origin, where a push goes, when %s names another remote',
  async (path, separatePushRemote) => {
    const { project, operations, track, commit } = await history();
    const base = await commit('Base', 1);
    const next = await commit('Next', 2, base);
    await track(base);
    await git.addRemote({
      ...project,
      remote: 'review',
      url: 'https://example.com/review.git',
    });
    await git.writeRef({
      ...project,
      ref: 'refs/remotes/review/' + branch,
      value: next,
    });
    await git.setConfig({ ...project, path, value: 'review' });
    expect(await operations.gitFacts(repo)).toMatchObject({
      remote: { kind: 'known', value: true },
      unpushed: { kind: 'known', value: 1 },
      separatePushRemote,
    });
  },
);

it.each([
  ['another address', 'https://example.com/review.git', 'unknown', true],
  ['the same address', 'https://example.com/course.git', 'known', false],
])(
  'counts against origin only when it pushes where it pulls: %s',
  async (_name, value, kind, separatePushRemote) => {
    const { project, operations, track, commit } = await history();
    await track(await commit('Base', 1));
    await git.setConfig({ ...project, path: 'remote.origin.pushurl', value });
    expect(await operations.gitFacts(repo)).toMatchObject({
      remote: { kind: 'known', value: true },
      unpushed: { kind },
      separatePushRemote,
    });
  },
);

it.each([
  ['https://example.com/a.git', 'https://example.com/a.git'],
  ['https://someone@example.com/a.git', 'https://example.com/a.git'],
  ['https://someone:word@example.com/a.git', 'https://example.com/a.git'],
  ['someone@example.com:a.git', 'example.com:a.git'],
  ['https://someone:wo/rd@example.com/a.git', undefined],
  ['https://someone:wo@rd@example.com/a.git', undefined],
  ['https://example.com/a.git?key=word', undefined],
])(
  'gives the push address of %s without credentials',
  async (value, expected) => {
    const { project, operations, commit } = await history();
    await commit('Base', 1);
    await git.setConfig({ ...project, path: 'remote.origin.pushurl', value });
    const facts = await operations.gitFacts(repo);
    expect(facts.pushAddress).toBe(expected);
    expect(JSON.stringify(facts)).not.toMatch(/someone|word|rd@/);
  },
);

it('claims no count when the project has no origin to push to', async () => {
  const { project, operations, commit } = await history();
  const base = await commit('Base', 1);
  await git.deleteRemote({ ...project, remote: 'origin' });
  await git.addRemote({
    ...project,
    remote: 'upstream',
    url: 'https://example.com/course.git',
  });
  await git.writeRef({
    ...project,
    ref: 'refs/remotes/upstream/' + branch,
    value: base,
  });
  await git.setConfig({
    ...project,
    path: 'branch.' + branch + '.remote',
    value: 'upstream',
  });
  expect(await operations.gitFacts(repo)).toMatchObject({
    // Pull still works, so the project counts as connected.
    remote: { kind: 'known', value: true },
    unpushed: {
      kind: 'unknown',
      reason:
        'A push goes to the remote "origin", which this project does not have.',
    },
  });
});

it('keeps a directory in place of the configuration from implying no remote', async () => {
  const { project, operations, commit } = await history();
  await commit('First', 1);
  project.fs.unlinkSync(gitdir + '/config');
  project.fs.mkdirSync(gitdir + '/config');
  expect(await operations.gitFacts(repo)).toMatchObject({
    remote: { kind: 'unknown' },
    unpushed: { kind: 'unknown' },
  });
});

it('gives the reason of a refused push as one short line of text', () => {
  const refusal = (error: string) =>
    pushRefusal({
      ok: true,
      refs: { 'refs/heads/main': { ok: false, error } },
    });
  expect(refusal('hook\u001b\n\u202edeclined ')).toBe(
    'The remote refused the push: hook declined',
  );
  expect(refusal('too long '.repeat(60))).toHaveLength(230);
  expect(refusal('')).toBe('The remote refused the push.');
  expect(pushRefusal({ ok: false, error: 'disk full', refs: {} })).toBe(
    'The remote refused the push.',
  );
});

it.each([
  ['https://ann:hidden@example.com/a', 'https://example.com/a'],
  ['https://ann:hid/den?x@example.com/a', 'https://[removed]'],
  ['https://hidden@example.com/a?b=hidden#hidden', 'https://example.com/a'],
  ['https://example.com/a?to=b@hidden', 'https://[removed]'],
  ['ann:hidden@example.com', 'example.com'],
  ['example.com/a?sig=hidden', 'example.com/a'],
  ['Authorization: Digest a="hidden", b="hidden"', 'Authorization: [removed]'],
  ['Bearer hidden was sent', 'Bearer [removed] was sent'],
  ['basic hidden', 'basic [removed]'],
  ['bearer token hidden', 'bearer [removed]'],
  ['access_token=hidden', 'access_token=[removed]'],
  ['{"token":"hidden hidden","a":1}', '{"token":[removed],"a":1}'],
  ['token hidden-1 is unknown', 'token [removed] is unknown'],
  ['password = hidden', 'password = [removed]'],
  ['sent hidden0hidden0hidden0hidden', 'sent [removed]'],
  [
    'x'.repeat(180) + ' https://ann:' + 'hidden'.repeat(9) + '@a.b',
    '[removed] https://a.b',
  ],
])('removes what can be a credential from the refusal %s', (error, shown) => {
  expect(
    pushRefusal({
      ok: true,
      refs: { 'refs/heads/main': { ok: false, error } },
    }),
  ).toBe('The remote refused the push: ' + shown);
});

it.each([
  'Commits on refs/heads/main-branch-protected need a review.',
  'Your token expired, ask an owner of the project.',
  'See https://example.com/rules/branches: two reviews are missing.',
])('keeps the ordinary refusal %s', (error) => {
  expect(
    pushRefusal({
      ok: true,
      refs: { 'refs/heads/main': { ok: false, error } },
    }),
  ).toBe('The remote refused the push: ' + error);
});
