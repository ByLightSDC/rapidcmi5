import {
  branchProblem,
  browserUnreachableText,
  checkRemoteUrl,
  desktopUnreachableText,
} from './remoteUrl';

/** Stands for a user name or a password. No host or message holds this text. */
const marker = 'zz-marker';

describe('checkRemoteUrl', () => {
  it.each([
    [
      'https://git.example.com/team/course.git',
      'https://git.example.com',
      'https://git.example.com/team/course.git',
    ],
    [
      ' HTTPS://Git.Example.com:443/Team/course ',
      'https://git.example.com',
      'https://git.example.com/Team/course',
    ],
  ])('accepts %s', (text, origin, url) => {
    expect(checkRemoteUrl(text)).toEqual({ origin, url });
  });

  it.each([
    ['a user and a password', `https://ann:${marker}@git.example.com/a.git`],
  ])('refuses a sign-in with %s and does not repeat it', (_label, text) => {
    const check = checkRemoteUrl(text);
    expect(check).toEqual({
      problem: 'Remove the user name and password from the URL.',
    });
    expect(JSON.stringify(check)).not.toContain(marker);
  });

  it.each([
    ['a query', `https://git.example.com/a?key=${marker}`, /"\?" or "#"/],
    ['no path', 'https://git.example.com', /path of the repository/],
    ['an empty path', 'https://git.example.com/', /path of the repository/],
  ])('refuses a URL with %s', (_label, text, problem) => {
    const check = checkRemoteUrl(text);
    expect(check).toEqual({ problem: expect.stringMatching(problem) });
    expect(JSON.stringify(check)).not.toContain(marker);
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
    'a\u00a0b',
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
