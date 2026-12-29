import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type http from 'isomorphic-git/http/web';
import { createFsFromVolume, Volume } from 'memfs';
import { repoNameInUseMessage } from '../course/messages';
import { GitFS } from '../storage/fileSystem';
import { fsType } from '../storage/repository';
import { cloneFailure } from './cloneFailure';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath, GitOperations } from './gitOperations';
import { serveRepository } from './test/gitServer';

type Request = typeof http.request;

// The clone runs against a real Git repository. Only the way to it and the disk
// are replaced.

const url = 'https://git.example.com/ada/course.git';
const user = 'ada';
const password = 'made-up-word';
let remote: string;
let volume: InstanceType<typeof Volume>;
let requests: { method?: string; signIn?: string }[];

const inRemote = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-C',
      remote,
      '-c',
      'user.name=Ada',
      '-c',
      'user.email=a@example.com',
    ].concat(args),
    { stdio: 'pipe' },
  );
const commitRemote = (text: string) => {
  writeFileSync(`${remote}/lesson.md`, text);
  inRemote('add', '.');
  inRemote('commit', '-m', text);
};

/** Notes what each request signs in with before the server answers it. */
const noting =
  (answer: Request): Request =>
  (request) => {
    requests.push({
      method: request.method,
      signIn: request.headers?.['Authorization'],
    });
    return answer(request);
  };
const signedIn = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
/** A server that answers only the account of this spec. */
const protectedServer: Request = async (request) =>
  request.headers?.['Authorization'] === signedIn
    ? serveRepository(remote)(request)
    : { url, statusCode: 401, statusMessage: 'Sign in', headers: {} };

beforeEach(() => {
  remote = mkdtempSync(`${tmpdir()}/rapidcmi5-clone-`);
  inRemote('init', '-b', 'lessons');
  volume = Volume.fromJSON({}, '/');
  requests = [];
});
afterEach(() => rmSync(remote, { recursive: true, force: true }));

describe.each([
  ['browser storage', fsType.inBrowser],
  ['a folder', fsType.localFileSystem],
])('a clone into %s', (_place, fileSystemType) => {
  const repo = { fileSystemType, repoName: 'course' };
  const dir = getRepoPath(repo);

  const clone = async (
    answer: Request,
    { branch = '', user = '', password = '', shallow = false } = {},
  ) => {
    const files = new GitFS(false);
    files.fs = createFsFromVolume(volume);
    await new GitOperations(files, { request: noting(answer) }).cloneRepo(
      'course',
      fileSystemType,
      url,
      branch,
      user,
      password,
      shallow,
    );
  };
  const text = (path: string) => volume.readFileSync(path, 'utf8');
  const git = (path: string) => `${getGitDirectory(dir)}/${path}`;

  beforeEach(() => volume.mkdirSync(`${dir}/..`, { recursive: true }));

  describe('of a repository with two saves', () => {
    beforeEach(() => {
      commitRemote('First');
      commitRemote('Second');
    });

    it('takes the default branch when no branch is given', async () => {
      await clone(serveRepository(remote));
      expect(text(git('HEAD'))).toBe('ref: refs/heads/lessons\n');
      expect(text(`${dir}/lesson.md`)).toBe('Second');
    });

    it('takes the branch that is given', async () => {
      inRemote('branch', 'older', 'HEAD~1');
      await clone(serveRepository(remote), { branch: 'older' });
      expect(text(git('HEAD'))).toBe('ref: refs/heads/older\n');
      expect(text(`${dir}/lesson.md`)).toBe('First');
    });

    it('takes only the last save when it is shallow', async () => {
      const tip = inRemote('rev-parse', 'HEAD').toString();
      await clone(serveRepository(remote), { shallow: true });
      expect(text(git('shallow'))).toBe(tip);
    });

    it('takes the whole history when it is not shallow', async () => {
      await clone(serveRepository(remote));
      expect(volume.existsSync(git('shallow'))).toBe(false);
    });

    it('sends no sign-in when the author gave none', async () => {
      const error = await clone(protectedServer).catch((each) => each);
      expect(cloneFailure(error)).toEqual({ reason: 'sign-in' });
      expect(requests).toEqual([{ method: 'GET', signIn: undefined }]);
      expect(volume.existsSync(dir)).toBe(false);
    });

    it('refuses a wrong sign-in and then works with the right one', async () => {
      const wrong = await clone(protectedServer, {
        user,
        password: 'other',
      }).catch((each) => each);
      expect(cloneFailure(wrong)).toEqual({ reason: 'sign-in' });
      await clone(protectedServer, { user, password });
      expect(text(`${dir}/lesson.md`)).toBe('Second');
      const stored = Object.values(volume.toJSON()).join('\n');
      expect(text(git('config'))).toContain(`url = ${url}`);
      expect(stored).not.toContain(password);
      expect(stored).not.toContain(signedIn.split(' ')[1]);
    });

    it('leaves nothing when the connection breaks', async () => {
      const error = await clone(async (request) => {
        const answer = await serveRepository(remote)(request);
        if (!request.body) return answer;
        return {
          ...answer,
          body: (async function* () {
            yield new Uint8Array([48, 48]);
            throw new TypeError('network error');
          })(),
        };
      }).catch((each) => each);
      expect(cloneFailure(error)).toEqual({ reason: 'unreachable' });
      expect(volume.existsSync(dir)).toBe(false);
    });

    it('names a branch that is not there', async () => {
      const error = await clone(serveRepository(remote), {
        branch: 'missing',
      }).catch((each) => each);
      expect(cloneFailure(error)).toEqual({ reason: 'no-branch' });
      expect(volume.existsSync(dir)).toBe(false);
    });

    it('lets one of two clones with the same name win', async () => {
      const results = await Promise.allSettled([
        clone(serveRepository(remote)),
        clone(serveRepository(remote)),
      ]);
      const [refusal, ...others] = results.flatMap((each) =>
        each.status === 'rejected' ? [each.reason] : [],
      );
      expect(others).toEqual([]);
      expect(cloneFailure(refusal)).toEqual({ reason: 'name-in-use' });
      expect(text(`${dir}/lesson.md`)).toBe('Second');
    });

    it.each(['COURSE', 'Course'])(
      'refuses the name before it asks the server when %s is there',
      async (taken) => {
        volume.mkdirSync(`${dir}/../${taken}`);
        await expect(clone(serveRepository(remote))).rejects.toThrow(
          repoNameInUseMessage,
        );
        expect(requests).toEqual([]);
      },
    );
  });

  it('makes a project from an empty repository', async () => {
    await clone(serveRepository(remote));
    expect(text(git('config'))).toContain(`url = ${url}`);
    expect(volume.readdirSync(dir)).toHaveLength(1);
  });
});

describe('a clone in the desktop app', () => {
  const answer = jest.fn();
  const clone = () =>
    new GitOperations(new GitFS(true)).cloneRepo(
      'course',
      fsType.localFileSystem,
      url,
      '',
      '',
      '',
      false,
    );

  beforeEach(() => {
    const desktop: Partial<Window['fsApi']> = { cloneRepo: answer };
    Reflect.set(window, 'fsApi', desktop);
  });
  afterEach(() => Reflect.deleteProperty(window, 'fsApi'));

  it('fails with the reason that the main process gives', async () => {
    answer.mockResolvedValue({
      failure: { reason: 'no-access' },
      leftAt: 'course',
    });
    const error = await clone().catch((each) => each);
    expect(cloneFailure(error)).toEqual({ reason: 'no-access' });
    expect(error).toMatchObject({ folderName: 'course' });
  });

  it('gives the project when there is no refusal', async () => {
    answer.mockResolvedValue(undefined);
    await expect(clone()).resolves.toMatchObject({ repoName: 'course' });
  });
});
