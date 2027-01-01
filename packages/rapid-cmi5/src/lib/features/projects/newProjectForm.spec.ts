import {
  NewProjectChecks,
  newProjectProblems,
  newProjectRequest,
  NewProjectValues,
} from './newProjectForm';

const base: NewProjectValues = {
  name: 'Course',
  place: 'folder',
  start: 'blank',
  packageFile: undefined,
  courseName: '',
  lessonName: 'Lesson 1',
  description: '',
  courseId: 'https://course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
  branch: 'main',
  authorName: '',
  authorEmail: '',
  rememberAuthor: false,
  remoteUrl: '',
  remoteUser: '',
  remotePassword: '',
  rememberSignIn: false,
};
const checks: NewProjectChecks = {
  takenNames: [],
  checkRemoteUrl: (url) =>
    url.startsWith('https://')
      ? { origin: new URL(url).origin }
      : { problem: 'Must start with https://' },
  branchProblem: (branch) => (branch.includes(' ') ? 'No spaces.' : undefined),
};
const problems = (changed: Partial<NewProjectValues>) =>
  newProjectProblems({ ...base, ...changed }, checks);

describe('newProjectProblems', () => {
  it('accepts the name alone', () => {
    expect(problems({})).toEqual({});
  });

  it('shows what the checks of the branch and the remote say', () => {
    expect(problems({ branch: ' bad name ' })).toEqual({
      branch: 'No spaces.',
    });
    expect(problems({ branch: ' ' })).toEqual({
      branch: 'Enter a branch name.',
    });
    expect(problems({ remoteUrl: 'http://example.com' })).toEqual({
      remoteUrl: 'Must start with https://',
    });
  });

  it('checks the form of an email that may be left out', () => {
    for (const authorEmail of [
      '"a>b"@example.com',
      '"a\tb"@example.com',
      'a'.repeat(500) + '@example.com',
    ])
      expect(problems({ authorEmail }).authorEmail).toBeDefined();
    expect(problems({ authorEmail: 'ann' })).toEqual({
      authorEmail: 'Enter an email address such as name@example.com.',
    });
  });

  it('asks for the missing parts of a sign-in', () => {
    expect(Object.keys(problems({ remoteUser: 'ann' }))).toEqual([
      'remoteUrl',
      'remotePassword',
    ]);
    expect(
      Object.keys(
        problems({ remoteUrl: 'https://example.com/a', remotePassword: 'x' }),
      ),
    ).toEqual(['remoteUser']);
  });

  it('checks the course ID and lesson of a blank course only', () => {
    const empty = { courseId: 'http://course', lessonName: ' ' };
    expect(Object.keys(problems(empty))).toEqual(['lessonName', 'courseId']);
    expect(
      problems({
        ...empty,
        start: 'package',
        packageFile: new File(['zip'], 'a.zip'),
      }),
    ).toEqual({});
  });
});

describe('newProjectRequest', () => {
  it('fills the course name and leaves out what is not given', () => {
    expect(
      newProjectRequest({ ...base, name: ' Cafe\u0301 One ' }, checks),
    ).toEqual({
      name: 'cafe-one',
      place: 'folder',
      start: {
        kind: 'blank',
        courseId: 'https://course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
        lessonName: 'Lesson 1',
      },
      courseName: 'Caf\u00e9 One',
      description: '',
      branch: 'main',
      author: undefined,
      remote: undefined,
    });
  });

  it('adds a UUID to a course ID that the author typed without one', () => {
    const typed = { ...base, courseId: ' https://course/mine ' };
    expect(newProjectRequest(typed, checks).start).toEqual({
      kind: 'blank',
      courseId: expect.stringMatching(
        /^https:\/\/course\/mine\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
      ),
      lessonName: 'Lesson 1',
    });
  });

  it.each([
    'https://example.com/field-0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
    'https://example.com/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69/second',
  ])('leaves the course ID %s as it is', (courseId) => {
    expect(newProjectRequest({ ...base, courseId }, checks).start).toEqual({
      kind: 'blank',
      courseId,
      lessonName: 'Lesson 1',
    });
  });

  it('never keeps an incomplete author or sign-in', () => {
    const { author, remote } = newProjectRequest(
      {
        ...base,
        authorName: 'Ann',
        rememberAuthor: true,
        remoteUrl: 'https://example.com/a.git',
        remoteUser: 'ann',
        rememberSignIn: true,
      },
      checks,
    );
    expect(author?.remember).toBe(false);
    expect(remote?.signIn?.remember).toBe(false);
  });

  it('binds the sign-in to the origin of the remote', () => {
    const { remote } = newProjectRequest(
      {
        ...base,
        remoteUrl: 'https://Example.com:8443/team/a.git',
        remoteUser: 'ann',
        remotePassword: 'x',
      },
      checks,
    );
    expect(remote?.signIn).toEqual({
      origin: 'https://example.com:8443',
      user: 'ann',
      password: 'x',
      remember: false,
    });
  });
});

describe('newProjectProblems with a required commit author', () => {
  const required = (changed: Partial<NewProjectValues>) =>
    newProjectProblems(
      { ...base, ...changed },
      { ...checks, requireCommitAuthor: true },
    );

  it('asks for the name and the email, also for blank ones', () => {
    expect(required({ authorName: ' ', authorEmail: ' ' })).toEqual({
      authorName: 'Enter your name.',
      authorEmail: 'Enter your email.',
    });
  });

  it('checks the form of the email', () => {
    expect(required({ authorName: 'Ann', authorEmail: 'ann' })).toEqual({
      authorEmail: 'Enter an email address such as name@example.com.',
    });
    expect(
      required({ authorName: 'Ann', authorEmail: ' ann@example.com ' }),
    ).toEqual({});
  });

  it('leaves the author optional when nothing asks for it', () => {
    expect(problems({ authorName: '', authorEmail: '' })).toEqual({});
  });
});
