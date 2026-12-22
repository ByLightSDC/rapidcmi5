import {
  cleanProjectName,
  freeProjectName,
  projectFolderName,
  projectNameFromUrl,
  projectNameProblem,
} from './projectName';

const nameTaken = 'A project already has this name. Choose a different name.';

describe('projectNameProblem', () => {
  it.each(['', '   '])('asks for a name when it is %j', (name) => {
    expect(projectNameProblem(name, [])).toBe('Enter a project name.');
  });

  it('accepts 100 characters and refuses 101', () => {
    expect(projectNameProblem('a'.repeat(100), [])).toBeUndefined();
    expect(projectNameProblem('a'.repeat(101), [])).toBe(
      'Use at most 100 characters.',
    );
  });

  it('counts the characters after trimming', () => {
    expect(projectNameProblem(` ${'a'.repeat(100)} `, [])).toBeUndefined();
  });

  it.each(['one\ttwo', 'one\ntwo', 'one\rtwo'])(
    'refuses %j, as every name field does',
    (name) => {
      expect(projectNameProblem(name, [])).toBe(
        'Use one line of text without tabs.',
      );
    },
  );

  it.each(['Network essentials', "Ann's course", 'Kurs Ä', '日本語', '_1'])(
    'accepts %j',
    (name) => {
      expect(projectNameProblem(name, [])).toBeUndefined();
    },
  );

  it.each([
    ['  my course ', 'My Course'],
    ['MY COURSE', 'my course'],
    ['Caf\u0065\u0301', 'Caf\u00e9'],
    ['日本語', '日本語'],
  ])('finds that %j is the name %j', (name, taken) => {
    expect(projectNameProblem(name, ['Other', taken])).toBe(nameTaken);
  });

  it.each([
    ['My course!', 'My Course', 'my-course'],
    ['My Course', 'my-course', 'my-course'],
    ['my-course', 'My course!', 'my-course'],
    ['Kurs Ä', 'Kurs A', 'kurs-a'],
    ['Kurs A', 'Kurs Ä', 'kurs-a'],
  ])('finds that %j shares a folder with %j', (name, taken, folder) => {
    expect(projectFolderName(name)).toBe(folder);
    expect(projectNameProblem(name, [taken])).toBe(nameTaken);
  });

  it('finds two long names whose folders are the same after the cut', () => {
    const long = 'ß'.repeat(60);
    expect(projectNameProblem(`${long} two`, [`${long} one`])).toBe(nameTaken);
  });
});

describe('cleanProjectName', () => {
  it('trims the name and keeps one Unicode form', () => {
    expect(cleanProjectName('  Cafe\u0301 ')).toBe('Caf\u00e9');
  });
});

describe('projectFolderName', () => {
  it.each(['../outside', '..\\outside', '/outside'])(
    'keeps %j inside the parent folder',
    (name) => {
      expect(projectFolderName(name)).toBe('outside');
    },
  );

  it('gives both Unicode forms of a name the same folder', () => {
    expect(projectFolderName('\u304b\u3099')).toBe(projectFolderName('\u304c'));
  });

  it('gives a name without Latin letters a code, as today', () => {
    expect(projectFolderName('日本語')).toMatch(/^[a-z0-9]+$/);
  });

  it('has no folder without a name', () => {
    expect(projectFolderName('  ')).toBe('');
  });
});

describe('freeProjectName', () => {
  it('returns a free name as it is', () => {
    expect(freeProjectName(' Course ', ['Other'], 'imported')).toBe('Course');
  });

  it('adds the label, then a number', () => {
    const taken = ['Course'];
    expect(freeProjectName('course', taken, 'imported')).toBe(
      'course (imported)',
    );
    taken.push('Course (Imported)');
    expect(freeProjectName('course', taken, 'imported')).toBe(
      'course (imported 2)',
    );
    taken.push('course-imported-2');
    expect(freeProjectName('course', taken, 'imported')).toBe(
      'course (imported 3)',
    );
  });

  it('moves on when only the folder is taken', () => {
    expect(freeProjectName('Kurs Ä', ['kurs-a'], 'imported')).toBe(
      'Kurs Ä (imported)',
    );
  });

  it('cuts a long name so the suffix fits', () => {
    const name = 'a'.repeat(100);
    const free = freeProjectName(name, [name], 'imported');
    expect(free).toBe(`${'a'.repeat(89)} (imported)`);
    expect(projectNameProblem(free, [name])).toBeUndefined();
  });

  it('keeps the suffix in the folder of a name that grows there', () => {
    const name = 'ß'.repeat(100);
    const free = freeProjectName(name, [name], 'imported');
    expect(projectFolderName(free)).toMatch(/imported$/);
    expect(projectNameProblem(free, [name])).toBeUndefined();
  });

  it('never cuts a character in half', () => {
    const name = `${'a'.repeat(88)}${'😀'.repeat(6)}`;
    const free = freeProjectName(name, [name], 'imported');
    expect(free).toBe(`${'a'.repeat(88)} (imported)`);
  });
});

describe('projectNameFromUrl', () => {
  it.each([
    ['https://example.com/team/course.git', 'course'],
    ['https://example.com/team/course', 'course'],
    ['https://example.com/team/course/', 'course'],
    ['https://example.com/team/My%20Course.git?x=1', 'My Course'],
    ['https://example.com', ''],
    ['https://example.com/%E0%A4%A', ''],
    ['not an address', ''],
  ])('suggests from %s the name %j', (url, name) => {
    expect(projectNameFromUrl(url)).toBe(name);
  });
});
