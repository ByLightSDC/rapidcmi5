import AdmZip from 'adm-zip';
import fs from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zipCmi5 } from './outputs';

let root: string;
let course: string;
let zipPath: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(tmpdir(), 'cmi5-zip-test-'));
  course = path.join(root, 'course');
  zipPath = path.join(root, 'packages', 'course.zip');
  fs.mkdirSync(path.join(course, 'lesson'), { recursive: true });
  fs.writeFileSync(path.join(course, 'cmi5.xml'), '<courseStructure/>');
  fs.writeFileSync(path.join(course, 'lesson', 'slide.md'), '# Slide');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

/** Lets the disk take a few bytes and then no more. */
function fillDisk() {
  const write = fs.writeSync;
  let taken = false;
  vi.spyOn(fs, 'writeSync').mockImplementation(((
    file: number,
    bytes: Uint8Array,
  ) => {
    if (taken)
      throw Object.assign(new Error('ENOSPC: no space left on device'), {
        code: 'ENOSPC',
      });
    taken = true;
    return write(file, bytes, 0, 10);
  }) as typeof fs.writeSync);
}

it('replaces an earlier package with all files of the course', () => {
  fs.mkdirSync(path.dirname(zipPath));
  fs.writeFileSync(zipPath, 'earlier package');

  zipCmi5(course, zipPath);

  const zip = new AdmZip(zipPath);
  expect(zip.readAsText('cmi5.xml')).toBe('<courseStructure/>');
  expect(zip.readAsText('lesson/slide.md')).toBe('# Slide');
  expect(fs.readdirSync(path.dirname(zipPath))).toEqual(['course.zip']);
});

it('fails on a full disk and leaves no part of the package', () => {
  fillDisk();

  expect(() => zipCmi5(course, zipPath)).toThrow('ENOSPC');

  expect(fs.readdirSync(path.dirname(zipPath))).toEqual([]);
});

it('keeps the earlier package when the disk is full', () => {
  fs.mkdirSync(path.dirname(zipPath));
  fs.writeFileSync(zipPath, 'earlier package');
  fillDisk();

  expect(() => zipCmi5(course, zipPath)).toThrow('ENOSPC');

  expect(fs.readdirSync(path.dirname(zipPath))).toEqual(['course.zip']);
  expect(fs.readFileSync(zipPath, 'utf8')).toBe('earlier package');
});

it('writes a package whose name is as long as a disk allows', () => {
  const longPath = path.join(root, 'packages', `${'a'.repeat(251)}.zip`);

  zipCmi5(course, longPath);

  expect(new AdmZip(longPath).readAsText('cmi5.xml')).toBe(
    '<courseStructure/>',
  );
});

// Making a link needs a right on Windows that the account of a test can lack.
describe.skipIf(process.platform === 'win32')('course and zip links', () => {
  const release = () => path.join(root, 'releases', 'course-1.zip');

  beforeEach(() => {
    fs.mkdirSync(path.dirname(zipPath));
    fs.mkdirSync(path.dirname(release()));
  });

  it('keeps the earlier package when a folder links to an ancestor', () => {
    fs.writeFileSync(zipPath, 'earlier package');
    fs.symlinkSync('..', path.join(course, 'lesson', 'again'));

    expect(() => zipCmi5(course, zipPath)).toThrow(
      'The folder "lesson/again" leads back to a parent folder.',
    );
    expect(fs.readFileSync(zipPath, 'utf8')).toBe('earlier package');
  });

  it('keeps the earlier package when a link in the course is broken', () => {
    fs.writeFileSync(zipPath, 'earlier package');
    fs.symlinkSync('gone.md', path.join(course, 'lesson', 'more.md'));

    expect(() => zipCmi5(course, zipPath)).toThrow('ENOENT');
    expect(fs.readFileSync(zipPath, 'utf8')).toBe('earlier package');
  });

  for (const [state, earlier] of [
    ['an earlier package', 'earlier package'],
    ['a missing file', null],
  ] as const)
    it(`keeps leading to the package when it led to ${state}`, () => {
      if (earlier) fs.writeFileSync(release(), earlier);
      const next = path.join(root, 'packages', 'next.zip');
      fs.symlinkSync('next.zip', zipPath);
      fs.symlinkSync('../releases/course-1.zip', next);

      zipCmi5(course, zipPath);

      expect(fs.readlinkSync(zipPath)).toBe('next.zip');
      expect(fs.readlinkSync(next)).toBe('../releases/course-1.zip');
      expect(fs.lstatSync(release()).isFile()).toBe(true);
      expect(new AdmZip(release()).readAsText('cmi5.xml')).toBe(
        '<courseStructure/>',
      );
      expect(fs.readdirSync(path.dirname(release()))).toEqual(['course-1.zip']);
    });

  for (const [state, leadsTo, code] of [
    ['a missing folder', '../gone/course.zip', 'ENOENT'],
    ['itself', 'course.zip', 'ELOOP'],
  ])
    it(`stays when it leads to ${state}, and the build fails`, () => {
      fs.symlinkSync(leadsTo, zipPath);

      expect(() => zipCmi5(course, zipPath)).toThrow(code);

      expect(fs.readlinkSync(zipPath)).toBe(leadsTo);
      expect(fs.readdirSync(path.dirname(zipPath))).toEqual(['course.zip']);
    });
});
