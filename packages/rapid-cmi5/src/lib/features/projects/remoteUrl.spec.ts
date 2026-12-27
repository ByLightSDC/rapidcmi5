import {
  branchProblem,
  browserUnreachableText,
  checkRemoteUrl,
  desktopUnreachableText,
  isAllowedServer,
  serverOf,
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
    ['http://LoCALhosT/a', 'http://localhost', 'http://localhost/a'],
    [
      'http://127.0.0.1:3000/a',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3000/a',
    ],
    ['http://127.8.0.255/a', 'http://127.8.0.255', 'http://127.8.0.255/a'],
    ['http://[::1]:3000/a', 'http://[::1]:3000', 'http://[::1]:3000/a'],
  ])('accepts %s', (text, origin, url) => {
    expect(checkRemoteUrl(text)).toEqual({ origin, url });
  });

  it.each([
    '',
    'git.example.com/a',
    'http://git.example.com/a',
    'http://git.example.com/a?b',
    'http://10.0.0.1/a',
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
    ['a longer name', 'localhost.example.com'],
    ['a longer number', '127.0.0.1.example.com'],
    ['one number', '2130706433'],
    ['a short number', '127.1'],
    ['an octal part', '0177.0.0.1'],
    ['a leading zero', '127.0.0.01'],
    ['a hexadecimal number', '0x7f000001'],
    ['a hexadecimal part', '0x7f.0.0.1'],
    ['a dot after the number', '127.0.0.1.'],
    ['a dot after the name', 'localhost.'],
    ['an encoded name', '%6cocalhost'],
    ['an encoded number', '%3127.0.0.1'],
    ['a fullwidth name', '\uff4cocalhost'],
    ['a fullwidth number', '\uff1127.0.0.1'],
    ['a fullwidth dot', '127\uff0e0.0.1'],
    ['the long IPv6 form', '[0:0:0:0:0:0:0:1]'],
    ['a padded IPv6 form', '[::0001]'],
    ['an IPv4 address in IPv6', '[::ffff:127.0.0.1]'],
  ])('refuses http for this computer written with %s', (_label, host) => {
    expect(checkRemoteUrl(`http://${host}/a`)).toEqual({
      problem: 'Must start with https://',
    });
    expect(isAllowedServer(`http://${host}`)).toBe(false);
  });

  it.each([
    ['a user and a password', `https://ann:${marker}@git.example.com/a.git`],
    ['a user alone', `https://${marker}@git.example.com/a.git`],
    ['an empty user', 'https://@git.example.com/a.git'],
    ['a space', `https://ann:a ${marker}@git.example.com/a.git`],
    ['a second "@"', `https://ann:a@${marker}@git.example.com/a.git`],
    ['a wrong port', `https://ann:${marker}@git.example.com:bad/a.git`],
    ['three slashes', `https:///ann:${marker}@git.example.com/a.git`],
    ['a slash', `https://ann/${marker}@git.example.com/a.git`],
    ['a line break', `https://ann:a\n${marker}@git.example.com/a.git`],
    ['this computer', `http://ann:${marker}@localhost/a.git`],
    ['http', `http://ann:${marker}@git.example.com/a.git`],
  ])('refuses a sign-in with %s and does not repeat it', (_label, text) => {
    const check = checkRemoteUrl(text);
    expect(check).toEqual({
      problem: expect.stringMatching(/^Remove the user name and password/),
    });
    expect(JSON.stringify(check)).not.toContain(marker);
    expect(serverOf(text)).toBeUndefined();
  });

  it.each([
    ['a query', `https://git.example.com/a?key=${marker}`, /"\?" or "#"/],
    ['a hash', `https://git.example.com/a#${marker}`, /"\?" or "#"/],
    ['a space', 'https://git.example.com/a b', /spaces/],
    ['a line break', 'https://git.exam\nple.com/a', /spaces/],
    ['a backslash', 'https://git.example.com\\other/a', /backslashes/],
    ['a wrong port', 'https://git.example.com:bad/a', /not a valid URL/],
    ['no server', 'https://', /not a valid URL/],
    ['no path', 'https://git.example.com', /path of the repository/],
    ['an empty path', 'https://git.example.com/', /path of the repository/],
  ])('refuses a URL with %s', (_label, text, problem) => {
    const check = checkRemoteUrl(text);
    expect(check).toEqual({ problem: expect.stringMatching(problem) });
    expect(JSON.stringify(check)).not.toContain(marker);
  });
});

describe('serverOf', () => {
  it('knows the server before the path is there', () => {
    expect(serverOf('https://Git.example.com')).toBe('https://git.example.com');
    expect(serverOf('https://git.example.com/a')).toBe(
      'https://git.example.com',
    );
    expect(serverOf('http://git.example.com/a')).toBeUndefined();
    expect(serverOf('')).toBeUndefined();
  });
});

describe('isAllowedServer', () => {
  it.each([
    ['https://git.example.com', true],
    ['http://localhost:3000', true],
    ['http://127.0.0.1', true],
    ['http://[::1]', true],
    ['http://git.example.com', false],
    ['ftp://localhost', false],
    ['localhost', false],
  ])('answers for %s with %s', (address, allowed) => {
    expect(isAllowedServer(address)).toBe(allowed);
  });

  it('refuses a sign-in in the address', () => {
    expect(isAllowedServer('https://ann@git.example.com')).toBe(false);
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
