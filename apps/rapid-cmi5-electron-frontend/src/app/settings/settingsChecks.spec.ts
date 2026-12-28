import type { SSOConfig } from '@rapid-cmi5/cmi5-build-common';
import {
  changedAddresses,
  largestImport,
  readSignInFile,
  reasonOf,
} from './settingsChecks';

const file: SSOConfig = {
  ssoEnabled: true,
  keycloakUrl: 'https://sign-in.example.com/auth/',
  redirectUrl: 'https://app.example.com/callback',
  rangeRestApiUrl: 'https://service.example.com',
  quizBankApiUrl: 'https://quiz-bank.example.com',
  keycloakRealm: 'realm',
  keycloakClientId: 'client',
  keycloakScope: 'profile',
};
const read = (value: unknown, saved: SSOConfig | null = null) =>
  readSignInFile(JSON.stringify(value), saved);

describe('readSignInFile', () => {
  it('reads every field', () => {
    expect(read(file)).toEqual({ values: file, unknown: [] });
  });

  it('reads only the fields that the file has, also empty ones', () => {
    expect(read({ keycloakRealm: ' other ', quizBankApiUrl: '' })).toEqual({
      values: { keycloakRealm: 'other', quizBankApiUrl: '' },
      unknown: [],
    });
  });

  it('names a field that it does not know and leaves it out', () => {
    expect(read({ keycloakRealm: 'other', colour: 'red' })).toEqual({
      values: { keycloakRealm: 'other' },
      unknown: ['colour'],
    });
  });

  it('names the line of a mistake where the browser gives its position', () => {
    const text = '{\n  "keycloakRealm": "realm",\n  oops\n}';
    expect(readSignInFile(text, null)).toEqual({
      problem: 'The file is not valid JSON. See line 3.',
      fields: {},
    });
  });

  it.each([
    ['no JSON', 'keycloakRealm=realm', /not valid JSON/],
    ['an empty file', '', /not valid JSON/],
    ['an array', '[{"keycloakRealm":"realm"}]', /one JSON object/],
    ['null', 'null', /one JSON object/],
    ['a text', '"realm"', /one JSON object/],
    ['no known field', '{"colour":"red"}', /none of the sign-in settings/],
    ['too much text', `"${'a'.repeat(largestImport)}"`, /too large/],
  ])('refuses %s', (_label, text, problem) => {
    expect(readSignInFile(text, null)).toEqual({
      problem: expect.stringMatching(problem),
      fields: {},
    });
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['a number', { keycloakRealm: 3 }, 'Realm: Must be text.'],
    ['null', { keycloakScope: null }, 'Scope: Must be text.'],
    ['a switch as text', { ssoEnabled: 'on' }, 'Enable SSO: Must be true'],
    ['a long text', { keycloakClientId: 'a'.repeat(501) }, 'Client ID: Must'],
    [
      'an http address',
      { redirectUrl: 'http://app.example.com/callback' },
      'Redirect URL: Must start with https://',
    ],
    [
      'a user in an address',
      { keycloakUrl: 'https://ann@sign-in.example.com' },
      'Keycloak URL: Remove the user name',
    ],
  ])('refuses the whole file for %s', (_label, change, reason) => {
    expect(read({ ...file, ...change })).toEqual({
      problem: expect.stringContaining(reason),
      fields: expect.anything(),
    });
  });

  it('accepts an old http address only while it stays the same', () => {
    const saved = { ...file, rangeRestApiUrl: 'http://service.example.com' };
    expect(read(saved, saved)).toEqual({ values: saved, unknown: [] });
    expect(
      read({ ...saved, rangeRestApiUrl: 'http://other.example.com' }, saved),
    ).toHaveProperty('problem');
  });
});

it('lists every changed address and nothing else', () => {
  const next = {
    ...file,
    keycloakRealm: 'other',
    redirectUrl: 'https://app.example.com/other',
    quizBankApiUrl: '',
  };
  expect(changedAddresses(next, file)).toEqual([
    { label: 'Redirect URL', from: file.redirectUrl, to: next.redirectUrl },
    { label: 'Quiz Bank API URL', from: file.quizBankApiUrl, to: '' },
  ]);
  expect(changedAddresses(file, file)).toEqual([]);
});

it('gives the reason without the words of the desktop bridge', () => {
  expect(
    reasonOf(
      new Error(
        "Error invoking remote method 'userSettingsApi:setSSOConfig': Error: EACCES",
      ),
    ),
  ).toBe('EACCES');
  expect(reasonOf('Full')).toBe('Full');
});
