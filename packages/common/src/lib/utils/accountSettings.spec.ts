import { describe, expect, it } from 'vitest';
import type { SSOConfig } from '../types/user';
import {
  checkGitAccount,
  checkGitAuthor,
  checkSignInSettings,
  signInAddresses,
} from './accountSettings';

const settings: SSOConfig = {
  ssoEnabled: true,
  keycloakUrl: 'https://sign-in.example.com/auth/',
  redirectUrl: 'https://app.example.com/callback',
  rangeRestApiUrl: 'https://service.example.com',
  quizBankApiUrl: '',
  keycloakRealm: 'realm',
  keycloakClientId: 'client',
  keycloakScope: 'profile',
};

describe('checkGitAuthor', () => {
  it('drops the spaces around a name and an email', () => {
    expect(
      checkGitAuthor({ authorName: ' Ada ', authorEmail: ' ada@example.com ' }),
    ).toEqual({
      value: { authorName: 'Ada', authorEmail: 'ada@example.com' },
    });
  });

  it('accepts no author at all, and asks for the other half of one', () => {
    expect(checkGitAuthor({ authorName: '', authorEmail: '' })).toEqual({
      value: { authorName: '', authorEmail: '' },
    });
    expect(checkGitAuthor({ authorName: 'Ada', authorEmail: '' })).toEqual({
      problems: {
        authorName: undefined,
        authorEmail: 'This field is required.',
      },
    });
  });

  it.each(['ada', 'ada@example', 'Ada <ada@example.com>', '"a>b"@example.com'])(
    'refuses "%s" as an email',
    (authorEmail) => {
      expect(checkGitAuthor({ authorName: 'Ada', authorEmail })).toEqual({
        problems: {
          authorName: undefined,
          authorEmail: 'Enter an email address such as name@example.com.',
        },
      });
    },
  );
});

describe('checkGitAccount', () => {
  it('keeps the origin of any address on the server', () => {
    expect(
      checkGitAccount({
        origin: 'https://Git.example.com/team/course.git',
        username: ' ada ',
        password: ' made up ',
      }),
    ).toEqual({
      value: {
        origin: 'https://git.example.com',
        username: 'ada',
        password: ' made up ',
      },
    });
  });
});

describe('checkSignInSettings', () => {
  it.each(signInAddresses)('reads null in %s as no address', (name) => {
    const empty = {
      ssoEnabled: false,
      keycloakUrl: '',
      redirectUrl: '',
      rangeRestApiUrl: '',
      quizBankApiUrl: '',
      keycloakRealm: '',
      keycloakClientId: '',
      keycloakScope: '',
    };
    expect(checkSignInSettings({ ...empty, [name]: null }, null)).toEqual({
      value: empty,
    });
  });

  const problemsOf = (
    change: Partial<Record<keyof SSOConfig, unknown>>,
    saved: SSOConfig | null = null,
  ) => {
    const checked = checkSignInSettings({ ...settings, ...change }, saved);
    if (!('problems' in checked)) return [];
    return Object.entries(checked.problems)
      .filter(([, problem]) => problem)
      .map(([name]) => name);
  };

  it('asks for every field but Quiz Bank while SSO is on', () => {
    const empty = Object.fromEntries(
      Object.keys(settings).map((name) => [name, '']),
    );
    expect(problemsOf({ ...empty, ssoEnabled: true })).toEqual([
      'keycloakUrl',
      'redirectUrl',
      'rangeRestApiUrl',
      'keycloakRealm',
      'keycloakClientId',
      'keycloakScope',
    ]);
    expect(problemsOf({ ...empty, ssoEnabled: false })).toEqual([]);
  });

  it.each([
    'keycloakUrl',
    'redirectUrl',
    'rangeRestApiUrl',
    'quizBankApiUrl',
  ] as const)('checks %s, and keeps one that is saved', (name) => {
    const old = 'http://old.example.com/path';
    expect(problemsOf({ [name]: old })).toEqual([name]);
    expect(problemsOf({ [name]: old }, { ...settings, [name]: old })).toEqual(
      [],
    );
    expect(
      problemsOf({ [name]: `${old}/2` }, { ...settings, [name]: old }),
    ).toEqual([name]);
    expect(problemsOf({ [name]: 'http://localhost:8080/path' })).toEqual([]);
  });
});
