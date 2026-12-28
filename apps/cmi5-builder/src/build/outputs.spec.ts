import AdmZip from 'adm-zip';
import fs from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
