import { describe, expect, it } from 'vitest';
import {
  isAllowedServer,
  readServerAddress,
  serverOf,
  serverOfRemote,
} from './serverAddress';

/** Stands for a user name or a password. No host or message holds this text. */
const marker = 'zz-marker';

describe('readServerAddress', () => {
  it.each([
    [
      'https://git.example.com/team/course.git',
      'https://git.example.com',
      'https://git.example.com/team/course.git',
    ],
    [
      'https://git.example.com',
      'https://git.example.com',
      'https://git.example.com/',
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
  ])('accepts %s', (text, origin, href) => {
    const read = readServerAddress(text);
    expect('url' in read && read.url.href).toBe(href);
    expect(serverOf(text)).toBe(origin);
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
    expect(readServerAddress(text)).toEqual({
      problem: 'Must start with https://',
    });
    expect(serverOf(text)).toBeUndefined();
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
    expect(readServerAddress(`http://${host}/a`)).toEqual({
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
    const read = readServerAddress(text);
    expect(read).toEqual({
      problem: 'Remove the user name and password from the URL.',
    });
    expect(JSON.stringify(read)).not.toContain(marker);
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
  ])('refuses an address with %s', (_label, text, problem) => {
    const read = readServerAddress(text);
    expect(read).toEqual({ problem: expect.stringMatching(problem) });
    expect(JSON.stringify(read)).not.toContain(marker);
  });
});

describe('serverOfRemote', () => {
  it.each([
    ['https://git.example.com/a.git', 'https://git.example.com'],
    ['https://ann@git.example.com/a.git', 'https://git.example.com'],
    [' HTTPS://ann@Git.example.com:8443/a ', 'https://git.example.com:8443'],
    ['https://ann%40example.com@git.example.com/a', 'https://git.example.com'],
    ['https://ann@git.example.com/@team/a', 'https://git.example.com'],
    ['http://ann@localhost:3000/a', 'http://localhost:3000'],
  ])('names the server of %s', (text, origin) => {
    expect(serverOfRemote(text)).toBe(origin);
  });

  it.each([
    ['a password', `https://ann:${marker}@git.example.com/a.git`],
    ['an empty password', 'https://ann:@git.example.com/a.git'],
    ['a password alone', `https://:${marker}@git.example.com/a.git`],
    ['an encoded colon', `https://ann%3A${marker}@git.example.com/a.git`],
    ['a slash before the "@"', `https://ann/${marker}@git.example.com/a.git`],
    ['a backslash before the "@"', 'https://ann\\b@git.example.com/a.git'],
    ['a second "@"', `https://ann@${marker}@git.example.com/a.git`],
    ['an empty user', 'https://@git.example.com/a.git'],
    ['http', 'http://ann@git.example.com/a.git'],
    ['another scheme', 'ssh://ann@git.example.com/a.git'],
    ['no scheme', 'git@git.example.com:a/b.git'],
  ])('names none for an address with %s', (_label, text) => {
    expect(serverOfRemote(text)).toBeUndefined();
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
    ['https://ann@git.example.com', false],
  ])('answers for %s with %s', (address, allowed) => {
    expect(isAllowedServer(address)).toBe(allowed);
  });
});
