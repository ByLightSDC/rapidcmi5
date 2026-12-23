import {
  branchProblem,
  browserUnreachableText,
  checkRemoteUrl,
  desktopUnreachableText,
  isAllowedServer,
} from './remoteUrl';

describe('checkRemoteUrl', () => {
  it.each([
    [
      'https://git.example.com/team/course.git',
      'https://git.example.com',
      'https://git.example.com/team/course.git',
    ],
    [
      'https://git.example.com/team/course',
      'https://git.example.com',
      'https://git.example.com/team/course',
    ],
    [
      ' HTTPS://Git.Example.com:443/Team/course ',
      'https://git.example.com',
      'https://git.example.com/Team/course',
    ],
    [
      'https://git.example.com:8443/course.git',
      'https://git.example.com:8443',
      'https://git.example.com:8443/course.git',
    ],
    [
      'https://git.example.com/@team/course',
      'https://git.example.com',
      'https://git.example.com/@team/course',
    ],
    [
      'http://localhost:3000/a',
      'http://localhost:3000',
      'http://localhost:3000/a',
    ],
    [
      'http://127.0.0.1:3000/a',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3000/a',
    ],
    ['http://127.8.0.1/a', 'http://127.8.0.1', 'http://127.8.0.1/a'],
    ['http://[::1]:3000/a', 'http://[::1]:3000', 'http://[::1]:3000/a'],
  ])('accepts %s', (text, origin, url) => {
    expect(checkRemoteUrl(text)).toEqual({ origin, url });
  });

  it.each([
    '',
    'git.example.com/a',
    'http://git.example.com/a',
    'http://localhost.example.com/a',
    'http://127.0.0.1.example.com/a',
    'http://10.0.0.1/a',
    'http://git.example.com/a?b',
    'ssh://git.example.com/a',
    'git@git.example.com:a/b.git',
    'https:git.example.com/a',
    'ftp://git.example.com/a',
  ])('refuses "%s", which is not HTTPS', (text) => {
    expect(checkRemoteUrl(text)).toEqual({
      problem: 'Must start with https://',
    });
  });

  it.each([
    'https://ann:hidden@git.example.com/a.git',
    'https://hidden@git.example.com/a.git',
    'https://@git.example.com/a.git',
    'https://ann:hid den@git.example.com/a.git',
    'https://ann:hid@den@git.example.com/a.git',
    'https://ann:hidden@git.example.com:bad/a.git',
    'https:///ann:hidden@git.example.com/a.git',
    'https://ann/hid:den@git.example.com/a.git',
    'https://ann:hid\nden@git.example.com/a.git',
    'http://ann:hidden@localhost/a.git',
    'http://ann:hidden@git.example.com/a.git',
  ])('refuses the credentials in %s without repeating them', (text) => {
    const check = checkRemoteUrl(text);
    expect(check).toEqual({
      problem: expect.stringMatching(/^Remove the user name and password/),
    });
    expect(JSON.stringify(check)).not.toMatch(/hid|den@|ann/);
  });

  it.each([
    ['https://git.example.com/a?key=hidden', /"\?" or "#"/],
    ['https://git.example.com/a#main', /"\?" or "#"/],
    ['https://git.example.com/a b', /spaces/],
    ['https://git.exam\nple.com/a', /spaces/],
    ['https://git.example.com\\other/a', /backslashes/],
    ['https://git.example.com:bad/a', /not a valid URL/],
    ['https://', /not a valid URL/],
    ['https://git.example.com', /path of the repository/],
    ['https://git.example.com/', /path of the repository/],
  ])('refuses %j', (text, problem) => {
    const check = checkRemoteUrl(text);
    expect(check).toEqual({ problem: expect.stringMatching(problem) });
    expect(JSON.stringify(check)).not.toContain('hidden');
  });
});

describe('isAllowedServer', () => {
  it.each([
    ['https://git.example.com', true],
    ['http://localhost:3000', true],
    ['http://127.0.0.1', true],
    ['http://[::1]', true],
    ['http://git.example.com', false],
    ['http://localhost.example.com', false],
    ['ftp://localhost', false],
  ])('answers for %s with %s', (address, allowed) => {
    expect(isAllowedServer(new URL(address))).toBe(allowed);
  });
});

describe('branchProblem', () => {
  it.each([
    'main',
    'feature/new-slide',
    'v1.2',
    'ann@home',
    'größe',
    'a.lock.b',
    'head',
  ])('accepts %s', (branch) => {
    expect(branchProblem(branch)).toBeUndefined();
  });

  it.each([
    '-main',
    'two words',
    'a\tb',
    'a\u0007b',
    'a~1',
    'a^',
    'a:b',
    'a?',
    'a*',
    'a[b',
    'a\\b',
    'a..b',
    'a@{1}',
    '@',
    'HEAD',
    '/a',
    'a/',
    'a//b',
    '.a',
    'a/.b',
    'a.',
    'a.lock',
    'a.lock/b',
  ])('refuses %j', (branch) => {
    expect(branchProblem(branch)).toEqual(expect.any(String));
  });
});

describe('the texts for a server that gives no answer', () => {
  it.each([
    ['clone' as const, 'cloning'],
    ['push' as const, 'pushing to it'],
    ['pull' as const, 'pulling from it'],
  ])('say what a browser may not do for %s', (action, words) => {
    expect(browserUnreachableText(action, 'git.example.com')).toBe(
      `Couldn't reach git.example.com. This server may not allow ${words} from a browser. Check your connection, or use the desktop app.`,
    );
  });

  it('do not mention the browser on desktop', () => {
    expect(desktopUnreachableText('git.example.com')).toBe(
      "Couldn't reach git.example.com. Check your connection and the repository URL.",
    );
  });
});
