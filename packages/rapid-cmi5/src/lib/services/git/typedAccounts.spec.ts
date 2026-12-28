import type { GitAccount } from '@rapid-cmi5/cmi5-build-common';
import { accountForRemote } from './savedAccounts';
import {
  forgetTypedAccountFor,
  forgetTypedAccounts,
  holdTypedAccount,
} from './typedAccounts';

const course = 'https://git.example.com/team/course.git';
const origin = 'https://git.example.com';
const typed = { origin, username: 'ada', password: 'typed' };
const saved: GitAccount = { origin, username: 'ada', password: 'saved' };

const keep = (url: string | undefined = course, accounts?: GitAccount[]) =>
  holdTypedAccount(
    { repoUsername: typed.username, repoPassword: typed.password },
    accounts,
  )(url);

afterEach(forgetTypedAccounts);

it('gives a typed sign-in to every project of the same server', () => {
  keep();
  expect(accountForRemote([], course)).toEqual(typed);
  expect(accountForRemote(undefined, `${origin}/other.git`)).toEqual(typed);
  expect(accountForRemote([], 'https://GIT.example.com:443/a')).toEqual(typed);
});

it('takes a remote that names a user as one of the same server', () => {
  const named = 'https://ada@git.example.com/team/course.git';
  expect(accountForRemote([saved], named)).toEqual(saved);
  keep(named);
  expect(accountForRemote([], named)).toEqual(typed);
  expect(accountForRemote([], course)).toEqual(typed);
});

it.each([
  ['another server', 'https://other.example.com/team/course.git'],
  ['a server that starts the same', 'https://git.example.com.test/course.git'],
  ['another port', 'https://git.example.com:8443/team/course.git'],
  ['another scheme', 'http://git.example.com/team/course.git'],
  ['a password in the address', 'https://ada:x@git.example.com/course.git'],
  ['a user and another server', 'https://ada@other.example.com/course.git'],
  ['no address', undefined],
])('gives nothing to %s', (_label, url) => {
  keep();
  expect(accountForRemote([], url)).toBeUndefined();
});

it('keeps this computer apart by its port', () => {
  keep('http://localhost:4100/course.git');
  expect(accountForRemote([], 'http://localhost:4100/a')?.password).toBe(
    'typed',
  );
  expect(accountForRemote([], 'http://localhost:4101/a')).toBeUndefined();
});

it.each([
  'http://git.example.com/course.git',
  'https://ada:x@git.example.com/course.git',
  'git@git.example.com:team/course.git',
  undefined,
])('keeps nothing for %s', (url) => {
  holdTypedAccount({
    repoUsername: typed.username,
    repoPassword: typed.password,
  })(url);
  expect(accountForRemote([], url)).toBeUndefined();
  expect(accountForRemote([], course)).toBeUndefined();
});

it('keeps nothing without a typed token', () => {
  holdTypedAccount({ repoUsername: 'ada', repoPassword: '' })(course);
  expect(accountForRemote([], course)).toBeUndefined();
});

it('uses a typed sign-in before the saved one until Settings changes it', () => {
  keep(course, [saved]);
  expect(accountForRemote([saved], course)).toEqual(typed);
  const replaced = { ...saved, password: 'replaced' };
  expect(accountForRemote([replaced], course)).toEqual(replaced);
  expect(accountForRemote([], course)).toBeUndefined();
});

it('goes back to the saved sign-in when the author uses it again', () => {
  keep(course, [saved]);
  holdTypedAccount(
    { repoUsername: saved.username, repoPassword: saved.password },
    [saved],
  )(course);
  expect(accountForRemote([saved], course)).toEqual(saved);
});

it('keeps nothing of an action that ends after all were forgotten', () => {
  const finish = holdTypedAccount({
    repoUsername: typed.username,
    repoPassword: typed.password,
  });
  forgetTypedAccounts();
  finish(course);
  expect(accountForRemote([], course)).toBeUndefined();
});

describe('when the sign-in of one server is forgotten', () => {
  const other = 'https://other.example.com/course.git';

  it('keeps the ones of the others', () => {
    keep(course);
    keep(other);
    forgetTypedAccountFor(origin);
    expect(accountForRemote([], course)).toBeUndefined();
    expect(accountForRemote([], other)?.password).toBe('typed');
  });

  it('keeps nothing of an action for it that ends later', () => {
    const start = () =>
      holdTypedAccount({
        repoUsername: typed.username,
        repoPassword: typed.password,
      });
    const [finish, finishOther] = [start(), start()];
    forgetTypedAccountFor(origin);
    finish(course);
    finishOther(other);
    expect(accountForRemote([], course)).toBeUndefined();
    expect(accountForRemote([], other)?.password).toBe('typed');

    start()(course);
    expect(accountForRemote([], course)).toEqual(typed);
  });
});
