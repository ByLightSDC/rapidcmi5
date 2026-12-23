import {
  CloneChecks,
  cloneProblems,
  cloneRequest,
  CloneValues,
  shownSignIn,
  withoutStaleConsent,
  withSignIn,
  withUrl,
} from './cloneForm';

const empty: CloneValues = {
  url: 'https://one.example/team/networks.git',
  name: 'Networks',
  place: 'folder',
  branch: '',
  rememberSignIn: false,
  authorName: '',
  authorEmail: '',
  rememberAuthor: false,
  shallow: false,
};
const checks: CloneChecks = {
  takenNames: ['Old course'],
  savedSignIns: [],
  requireCommitAuthor: false,
};
const saved = [{ origin: 'https://one.example', user: 'ann', password: 'x' }];

describe('cloneProblems', () => {
  it('accepts a URL and a name alone', () => {
    expect(cloneProblems(empty, checks)).toEqual({});
  });

  it('names what is wrong in each field', () => {
    expect(
      cloneProblems(
        {
          ...empty,
          url: ' ',
          name: 'old COURSE',
          branch: 'a b',
          authorEmail: 'ann',
        },
        checks,
      ),
    ).toEqual({
      url: 'Enter the URL of the repository.',
      name: 'A project already has this name. Choose a different name.',
      branch: expect.stringContaining('spaces'),
      authorEmail: 'Enter an email address such as name@example.com.',
    });
  });

  it('asks for both parts of a sign-in or for none', () => {
    expect(
      cloneProblems(withSignIn(empty, [], { user: 'ann' }), checks),
    ).toEqual({ signInPassword: 'Enter a personal access token.' });
    expect(
      cloneProblems(withSignIn(empty, [], { password: 'x' }), checks),
    ).toEqual({ signInUser: 'Enter a user name.' });
  });

  it('needs a sign-in only for the server that asked for one', () => {
    const asked = { ...checks, signInAskedBy: 'https://one.example' };
    expect(Object.keys(cloneProblems(empty, asked))).toEqual([
      'signInUser',
      'signInPassword',
    ]);
    expect(
      cloneProblems({ ...empty, url: 'https://two.example/a' }, asked),
    ).toEqual({});
  });

  it.each([
    [false, {}],
    [
      true,
      { authorName: 'Enter your name.', authorEmail: 'Enter your email.' },
    ],
  ])(
    'with requireCommitAuthor %s judges an empty author',
    (requireCommitAuthor, problems) => {
      expect(cloneProblems(empty, { ...checks, requireCommitAuthor })).toEqual(
        problems,
      );
      const values = {
        ...empty,
        authorName: 'Ann',
        authorEmail: 'ann@example.com',
      };
      expect(cloneProblems(values, { ...checks, requireCommitAuthor })).toEqual(
        {},
      );
    },
  );
});

describe('the sign-in of a clone', () => {
  it('is the saved one only for its own server', () => {
    expect(shownSignIn(empty, saved)).toMatchObject({ user: 'ann' });
    for (const url of [
      '',
      'https://two.example/a',
      'https://one.example:8443/a',
      'https://one.example.com/a',
      'http://one.example/a',
    ]) {
      expect(shownSignIn({ ...empty, url }, saved)).toEqual({
        user: '',
        password: '',
      });
    }
  });

  it('never replaces what the author typed', () => {
    const before = withSignIn({ ...empty, url: '' }, saved, { user: 'bo' });
    const values = withUrl(before, empty.url);
    expect(shownSignIn(values, saved).user).toBe('bo');
  });

  it('can be emptied to clone without the saved one', () => {
    const values = withSignIn(empty, saved, { user: '', password: '' });
    expect(cloneRequest(values, saved, false)?.signIn).toBeUndefined();
  });

  it('loses its token when the server changes', () => {
    const typed = withSignIn(empty, [], { user: 'ann', password: 'x' });
    const samePlace = withUrl(typed, 'https://one.example/other');
    expect(shownSignIn(samePlace, []).password).toBe('x');
    const broken = withUrl(typed, 'https://one.exam');
    const moved = withUrl(broken, 'https://two.example/a');
    expect(shownSignIn(moved, [])).toMatchObject({ user: 'ann', password: '' });
  });

  it('does not carry an edited saved token to another server', () => {
    const edited = withSignIn(empty, saved, { user: 'bo' });
    const moved = withUrl(edited, 'https://two.example/a');
    expect(shownSignIn(moved, saved)).toMatchObject({ password: '' });
  });

  it('keeps a token that was typed before the URL', () => {
    const typed = withSignIn({ ...empty, url: '' }, [], { password: 'x' });
    expect(shownSignIn(withUrl(typed, empty.url), []).password).toBe('x');
  });

  it('forgets a consent once a part is missing', () => {
    const typed = withSignIn(empty, [], { user: 'ann', password: 'x' });
    const agreed = { ...typed, rememberSignIn: true };
    expect(withoutStaleConsent(agreed).rememberSignIn).toBe(true);
    const cleared = withSignIn(agreed, [], { password: '' });
    expect(withoutStaleConsent(cleared).rememberSignIn).toBe(false);
  });
});

describe('cloneRequest', () => {
  it('leaves out what was not entered', () => {
    expect(cloneRequest(empty, [], false)).toEqual({
      url: 'https://one.example/team/networks.git',
      name: 'networks',
      place: 'folder',
      usePickedFolder: false,
      branch: undefined,
      signIn: undefined,
      author: undefined,
      shallow: false,
    });
  });

  it('binds the sign-in to the server of the URL', () => {
    expect(cloneRequest(empty, saved, true)).toMatchObject({
      usePickedFolder: true,
      signIn: { origin: 'https://one.example', user: 'ann', remember: false },
    });
  });

  it('is not built for a URL that cannot be used', () => {
    const url = 'https://ann:x@one.example/a';
    expect(cloneRequest({ ...empty, url }, [], false)).toBeUndefined();
  });
});
