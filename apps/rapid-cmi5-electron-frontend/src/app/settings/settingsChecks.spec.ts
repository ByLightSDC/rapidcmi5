import type { SSOConfig } from '@rapid-cmi5/cmi5-build-common';
import {
  changedAddresses,
  changedPlayerAddresses,
  largestImport,
  lineOfMistake,
  playerConfigProblem,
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

  it('names the line of a mistake', () => {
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

describe('lineOfMistake', () => {
  it.each([
    ['a value that is missing', '{\n"a": \n}', 3],
    ['a comma that is missing', '{\n"a": 1\n"b": 2\n}', 3],
    ['a comma too many', '{\n"a": 1,\n}', 3],
    ['a misspelled word', '{\n"a": trie,\n"b": 1\n}', 2],
    ['a line break in a text', '{\n"a": "x\ny"}', 2],
    ['single quotes', "{\n'a': 1\n}", 2],
    ['a number that starts with 0', '{\n"a": 01\n}', 2],
    ['more after the end', '{\n}\n{}', 3],
    ['an end that is missing', '{\n"a": [1,\n2\n\n', 3],
    ['no JSON at all', 'oops', 1],
    ['a mistake far down', `[\n${'1,\n'.repeat(5000)}oops\n]`, 5002],
  ])('finds %s', (_what, text, line) => {
    expect(lineOfMistake(text)).toBe(line);
  });
});

describe('playerConfigProblem', () => {
  const place = { name: 'default', url: '*', config: {} };
  const withConfig = (config: unknown) => ({
    locations: [{ ...place, config }],
  });
  const problemOf = (config: unknown, saved: unknown = withConfig({})) =>
    playerConfigProblem(JSON.stringify(config, null, 2), saved);

  it.each<[string, unknown]>([
    ['no field', {}],
    [
      'https and wss addresses',
      {
        DEVOPS_API_URL: 'https://api.example.com/path',
        DEVOPS_GQL_SUBSCRIPTIONS_URL: 'wss://live.example.com',
      },
    ],
    [
      'plain addresses of this computer',
      {
        DEVOPS_API_URL: 'http://localhost:3000',
        KEYCLOAK_URL: 'http://127.0.0.1:8080/',
        DEVOPS_GQL_SUBSCRIPTIONS_URL: 'ws://localhost:3000',
      },
    ],
    ['an address left empty', { KEYCLOAK_URL: '' }],
    ['a field nobody knows', { SOMETHING: [1], THEME: { any: 1 } }],
  ])('accepts %s', (_what, config) => {
    expect(problemOf(withConfig(config))).toBeUndefined();
  });

  it('accepts an empty url, which fits every server', () => {
    const config = { locations: [place, { ...place, url: '' }] };
    expect(problemOf(config)).toBeUndefined();
  });

  it.each<[string, unknown, string]>([
    ['a list', [], 'The file must hold a list named "locations". See line 1.'],
    ['null', null, 'The file must hold a list named "locations". See line 1.'],
    [
      'an object as locations',
      { colour: 'red', locations: {} },
      'The file must hold a list named "locations". See line 3.',
    ],
    [
      'no default',
      { colour: 'red', locations: [{ ...place, name: 'other' }] },
      'One location must have the name "default". See line 3.',
    ],
    ['no location', { locations: [] }, 'One location must have'],
    [
      'a text',
      { locations: ['x'] },
      'Location 1: "name" must be text. See line 3.',
    ],
    [
      'no name',
      { locations: [place, { url: 'a', config: {} }] },
      'Location 2: "name" must be text. See line 8.',
    ],
    [
      'a number as url',
      { locations: [place, { ...place, url: 1 }] },
      'Location 2: "url" must be text. See line 10.',
    ],
    [
      'a list as config',
      withConfig([]),
      'Location 1: "config" must be an object. See line 6.',
    ],
    [
      'a text as theme',
      withConfig({ KEYCLOAK_REALM: '"{[,:', THEME: 'x' }),
      'Location 1: "THEME" must be an object. See line 8.',
    ],
    [
      'a number as address',
      withConfig({ KEYCLOAK_URL: 1 }),
      'Location 1: "KEYCLOAK_URL" must be text. See line 7.',
    ],
    [
      'a long text',
      withConfig({ KEYCLOAK_REALM: 'a'.repeat(501) }),
      '"KEYCLOAK_REALM" must have at most 500 characters. See line 7.',
    ],
    [
      'a plain address',
      withConfig({ DEVOPS_API_URL: 'http://api.example.com' }),
      'Location 1, "DEVOPS_API_URL": Must start with https:// See line 7.',
    ],
    [
      'a plain live address',
      withConfig({ DEVOPS_GQL_SUBSCRIPTIONS_URL: 'ws://live.example.com' }),
      'Must start with wss:// See line 7.',
    ],
    [
      'https for the live address',
      withConfig({ DEVOPS_GQL_SUBSCRIPTIONS_URL: 'https://live.example.com' }),
      'Must start with wss:// See line 7.',
    ],
    [
      'a space in an address',
      withConfig({ KEYCLOAK_URL: ' https://one.example.com' }),
      'Remove spaces from the URL. See line 7.',
    ],
  ])('refuses %s', (_what, config, problem) => {
    expect(problemOf(config)).toContain(problem);
  });

  it('lets a plain address stay that the file holds, and no other', () => {
    const saved = withConfig({ DEVOPS_API_URL: 'http://api.example.com' });
    expect(problemOf(saved, saved)).toBeUndefined();
    const changed = withConfig({ DEVOPS_API_URL: 'http://api2.example.com' });
    expect(problemOf(changed, saved)).toContain('Must start with https://');
  });

  it('lets a saved plain address stay when its location is renamed', () => {
    const school = {
      name: 'school',
      url: 'lms.example.com',
      config: { DEVOPS_API_URL: 'http://api.example.com' },
    };
    const saved = { locations: [place, school] };
    const renamed = { locations: [place, { ...school, name: 'academy' }] };
    expect(problemOf(renamed, saved)).toBeUndefined();
  });

  it.each<[string, unknown[], string]>([
    [
      'another field',
      [
        {
          ...place,
          config: {
            DEVOPS_API_URL: 'http://api.example.com',
            KEYCLOAK_URL: 'http://api.example.com',
          },
        },
      ],
      'Location 1, "KEYCLOAK_URL": Must start with https:// See line 8.',
    ],
    [
      'another location',
      [
        { ...place, config: { DEVOPS_API_URL: 'http://api.example.com' } },
        {
          name: 'other',
          url: 'a',
          config: { DEVOPS_API_URL: 'http://api.example.com' },
        },
      ],
      'Location 2, "DEVOPS_API_URL": Must start with https:// See line 14.',
    ],
  ])('refuses a saved plain address in %s', (_what, locations, problem) => {
    const saved = withConfig({ DEVOPS_API_URL: 'http://api.example.com' });
    expect(problemOf({ locations }, saved)).toBe(problem);
  });

  it.each<[string, object]>([
    [
      'a location without a name',
      { locations: [place, { url: 'a', config: {} }] },
    ],
    ['no default', { locations: [{ ...place, name: 'other', url: 'a' }] }],
    ['no config', { locations: [place, { name: 'other', url: 'a' }] }],
    ['no list of locations', { KEYCLOAK_REALM: 'realm' }],
  ])(
    'lets a fault stay that the file holds, and no new one: %s',
    (_what, saved) => {
      expect(problemOf({ ...saved, colour: 'red' }, saved)).toBeUndefined();
      expect(problemOf({ ...saved, colour: 'red' })).toBeDefined();
      const { locations = [] } = saved as { locations?: unknown[] };
      const more = [...locations, { ...place, url: 1 }];
      expect(problemOf({ ...saved, locations: more }, saved)).toContain(
        '"url" must be text.',
      );
    },
  );
});

describe('changedPlayerAddresses', () => {
  const at = (url: string, address?: string) => ({
    name: 'test',
    url,
    config: { KEYCLOAK_URL: address },
  });
  const one = 'https://one.example.com';
  const two = 'https://two.example.com';
  const order = 'Locations, the first that fits a server is used';

  it('lists a new order, because the player uses the first that fits', () => {
    const wide = at('example.com', one);
    const narrow = at('school.example.com', two);
    const [start, end] = [at('start', one), at('end', one)];
    expect(
      changedPlayerAddresses(
        { locations: [start, wide, narrow, end] },
        { locations: [start, narrow, wide, end] },
      ),
    ).toEqual([
      {
        label: order,
        from: 'test (school.example.com), test (example.com)',
        to: 'test (example.com), test (school.example.com)',
      },
    ]);
  });

  it('lists a new location without addresses, because it can come first', () => {
    expect(
      changedPlayerAddresses(
        { locations: [at(''), at('a', one)] },
        { locations: [at('a', one)] },
      ),
    ).toEqual([{ label: order, from: '', to: 'test ()' }]);
  });

  it.each(['KEYCLOAK_URL', 'KEYCLOAK_REALM'])(
    'tells an empty %s, which turns signing in off, from none',
    (field) => {
      const withValue = (value?: string | null) => ({
        locations: [{ name: 'test', url: 'a', config: { [field]: value } }],
      });
      const label = `${field} of test (a)`;
      const empty = 'empty (turned off)';
      expect(changedPlayerAddresses(withValue(''), withValue())).toEqual([
        { label, from: '', to: empty },
      ]);
      expect(changedPlayerAddresses(withValue(), withValue(''))).toEqual([
        { label, from: empty, to: '' },
      ]);
      expect(changedPlayerAddresses(withValue(null), withValue())).toEqual([]);
    },
  );

  it('lists what a place gets, loses and keeps by its place', () => {
    expect(
      changedPlayerAddresses(
        { locations: [at('new', one), at('b', one), at('a', two)] },
        { locations: [at('a', one), at('b', one), at('old', two)] },
      ),
    ).toEqual([
      {
        label: order,
        from: 'test (a), test (b), test (old)',
        to: 'test (new), test (b), test (a)',
      },
      { label: 'KEYCLOAK_URL of test (a)', from: one, to: two },
      { label: 'KEYCLOAK_URL of test (old)', from: two, to: '' },
      { label: 'KEYCLOAK_URL of test (new)', from: '', to: one },
    ]);
  });

  it('tells two places with the same name and url apart', () => {
    expect(
      changedPlayerAddresses(
        { locations: [at('a', one), at('a', two)] },
        { locations: [at('a', one), at('a', one)] },
      ),
    ).toEqual([{ label: 'KEYCLOAK_URL of test (a), 2', from: one, to: two }]);
  });
});
