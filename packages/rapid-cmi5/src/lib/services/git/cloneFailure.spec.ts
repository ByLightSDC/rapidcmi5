import * as git from 'isomorphic-git';
import type { HttpClient } from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { AuthorError } from '../course/authorError';
import { repoNameInUseMessage } from '../course/messages';
import { UnfinishedProjectError } from '../storage/reserveRoot';
import {
  CloneFailedError,
  cloneFailure,
  cloneLogEntry,
  cloneRefusal,
  namingUnreachable,
  refusedClone,
  UnreachableError,
} from './cloneFailure';
import { GitRefusedError } from './gitIndex';

type Request = Parameters<HttpClient['request']>[0];
type Answer = Partial<Awaited<ReturnType<HttpClient['request']>>>;

const text = new TextEncoder();
const url = 'https://git.example.com/ada/course.git';
const line = (value: string) =>
  `${(value.length + 4).toString(16).padStart(4, '0')}${value}`;
const commit = 'a'.repeat(40);

/** The branches of a repository, as a Git server lists them. */
const listing = [
  line('# service=git-upload-pack\n'),
  '0000',
  line(`${commit} HEAD\0side-band-64k symref=HEAD:refs/heads/main\n`),
  line(`${commit} refs/heads/main\n`),
  '0000',
].join('');

async function* pieces(...parts: (string | Error)[]) {
  for (const part of parts) {
    if (part instanceof Error) throw part;
    yield text.encode(part);
  }
}

/** Clones from a server that gives these answers, and returns the error. */
async function errorOf(
  answer: (request: Request) => Promise<Answer>,
  options: { ref?: string } = {},
): Promise<unknown> {
  const http: HttpClient = {
    request: async (request) => ({
      url: request.url,
      statusCode: 200,
      statusMessage: 'Answer',
      headers: {},
      ...(await answer(request)),
    }),
  };
  return git
    .clone({
      fs: createFsFromVolume(new Volume()),
      http: namingUnreachable(http),
      dir: '/course',
      url,
      singleBranch: true,
      ...options,
    })
    .then(
      () => undefined,
      (error: unknown) => error,
    );
}

describe('the reason of a clone that a server ends', () => {
  it.each([
    [401, 'sign-in'],
    [203, 'sign-in'],
    [403, 'no-access'],
    [404, 'not-found'],
    [500, 'other'],
  ])('is told for the answer %s', async (statusCode, reason) => {
    const error = await errorOf(async () => ({
      statusCode,
      body: pieces('A page of the server'),
    }));
    expect(cloneFailure(error)).toEqual({ reason });
  });

  it('is a repository that is not there when a web page answers', async () => {
    const error = await errorOf(async () => ({
      headers: { 'content-type': 'text/html' },
      body: pieces('<!doctype html><title>Welcome</title>'),
    }));
    expect(cloneFailure(error)).toEqual({ reason: 'not-found' });
  });

  it('is a branch that is not there', async () => {
    const error = await errorOf(async () => ({ body: pieces(listing) }), {
      ref: 'lessons',
    });
    expect(cloneFailure(error)).toEqual({ reason: 'no-branch' });
  });
});

describe('a server that is not reached', () => {
  it('is told apart from a defect of the app with the same error', async () => {
    const offline = new TypeError('Failed to fetch');
    const error = await errorOf(async () => {
      throw offline;
    });
    expect(cloneFailure(error)).toEqual({ reason: 'unreachable' });
    expect(cloneFailure(offline)).toEqual({ reason: 'other' });
  });

  it('is told when the connection breaks in the list of branches', async () => {
    const [start, rest] = [listing.slice(0, 150), listing.slice(150)];
    expect(rest).toContain('refs/heads/main');
    const error = await errorOf(async () => ({
      body: pieces(start, new TypeError('network error')),
    }));
    expect(cloneFailure(error)).toEqual({ reason: 'unreachable' });
  });

  it('is told when the connection breaks while the files arrive', async () => {
    const error = await errorOf(async ({ body }) => ({
      body: body
        ? pieces(line('NAK\n'), new TypeError('network error'))
        : pieces(listing),
    }));
    expect(cloneFailure(error)).toEqual({ reason: 'unreachable' });
  });

  describe('in time', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('is given up when it never starts to answer', async () => {
      const warned = jest.spyOn(console, 'warn').mockImplementation();
      let ended: Promise<unknown> = Promise.resolve();
      const asked = new Promise<Request>((resolve) => {
        ended = errorOf((request) => {
          resolve(request);
          return new Promise(() => undefined);
        });
      });
      const { signal } = await asked;
      await jest.advanceTimersByTimeAsync(29_000);
      expect(signal?.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(2_000);
      expect(cloneFailure(await ended)).toEqual({ reason: 'unreachable' });
      expect(signal?.aborted).toBe(true);
      warned.mockRestore();
    });

    it.each([401, 200])(
      'is given up when its first answer %s starts and never ends',
      async (statusCode) => {
        const warned = jest.spyOn(console, 'warn').mockImplementation();
        let ended: Promise<unknown> = Promise.resolve();
        const reading = new Promise<Request>((resolve) => {
          ended = errorOf(async (request) => ({
            statusCode,
            body: (async function* () {
              yield text.encode(listing.slice(0, 150));
              resolve(request);
              await new Promise(() => undefined);
            })(),
          }));
        });
        const { signal } = await reading;
        await jest.advanceTimersByTimeAsync(29_000);
        expect(signal?.aborted).toBe(false);
        await jest.advanceTimersByTimeAsync(2_000);
        expect(signal?.aborted).toBe(true);
        expect(cloneFailure(await ended)).toEqual({ reason: 'unreachable' });
        warned.mockRestore();
      },
    );

    it('can take as long as it needs to send the files', async () => {
      let ended: Promise<unknown> = Promise.resolve();
      await new Promise<void>((asked) => {
        ended = errorOf(({ body }) => {
          if (!body) return Promise.resolve({ body: pieces(listing) });
          asked();
          return new Promise((resolve) =>
            setTimeout(() => resolve({ statusCode: 404 }), 600_000),
          );
        });
      });
      await jest.advanceTimersByTimeAsync(601_000);
      // The late answer of the server ends the clone, and not a limit.
      expect(cloneFailure(await ended)).toEqual({ reason: 'not-found' });
    });
  });
});

describe('the reason of any other error', () => {
  it('is found inside the errors that carry it', () => {
    const refused = new git.Errors.HttpError(401, 'Unauthorized', '');
    expect(cloneFailure(new UnfinishedProjectError('course', refused))).toEqual(
      { reason: 'sign-in' },
    );
    expect(
      cloneFailure(
        new git.Errors.MultipleGitError([new UnreachableError('offline')]),
      ),
    ).toEqual({ reason: 'unreachable' });
  });

  it('is the one that the desktop app gave', () => {
    expect(cloneFailure(new CloneFailedError({ reason: 'no-access' }))).toEqual(
      { reason: 'no-access' },
    );
  });

  it('is a name that is in use', () => {
    expect(cloneFailure(new Error(repoNameInUseMessage))).toEqual({
      reason: 'name-in-use',
    });
  });

  it('has a message only when it was written for the author', () => {
    const message = 'The lesson is too long.';
    expect(cloneFailure(new AuthorError(message))).toEqual({
      reason: 'other',
      message,
    });
    const leftOpen = Object.assign(new Error(message), { name: 'AbortError' });
    expect(cloneFailure(new UnfinishedProjectError('made', leftOpen))).toEqual({
      reason: 'other',
      message,
    });
    const refused = new GitRefusedError('gitHeld');
    expect(cloneFailure(refused)).toEqual({
      reason: 'other',
      message: refused.message,
    });
    expect(cloneFailure(new Error('at /home/ada/course'))).toEqual({
      reason: 'other',
    });
    expect(cloneFailure(undefined)).toEqual({ reason: 'other' });
  });
});

describe('a clone that the desktop app refused', () => {
  const sent = (error: unknown) =>
    refusedClone(JSON.parse(JSON.stringify(cloneRefusal(error))));

  it('has the same reason in the window', () => {
    const error = sent(new UnreachableError('offline'));
    expect(cloneFailure(error)).toEqual({ reason: 'unreachable' });
    expect(error).not.toBeInstanceOf(UnfinishedProjectError);
  });

  it('names the folder that was left', () => {
    const error = sent(
      new UnfinishedProjectError('course', new Error(repoNameInUseMessage)),
    );
    expect(cloneFailure(error)).toEqual({ reason: 'name-in-use' });
    expect(error).toMatchObject({ folderName: 'course' });
  });
});

it('keeps the answer of a server out of the log', async () => {
  const error = await errorOf(async () => ({
    statusCode: 500,
    statusMessage: 'You sent made-up-word',
    body: pieces('You sent made-up-word'),
  }));
  expect(cloneLogEntry(error)).toBe('HttpError 500');
  const disk = new Error('The disk is full');
  expect(cloneLogEntry(new UnfinishedProjectError('course', disk))).toBe(disk);
});
