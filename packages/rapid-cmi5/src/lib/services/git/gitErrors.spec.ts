import { failureReason, stagingFailureMessage } from './gitErrors';
import { gitRefusals } from './gitIndex';

it.each([
  ['The disk failed.', 'The disk failed'],
  ['Could not read first/notes.md', 'Could not read first/notes.md'],
  [
    "EACCES: permission denied, open '/home/author/course/.git/index'",
    'EACCES: permission denied',
  ],
  [
    "EPERM: operation not permitted, open 'C:\\Users\\author\\course'",
    'EPERM: operation not permitted',
  ],
  [
    "Error invoking remote method 'fs:findUnresolved': Error: EIO: i/o error, read",
    'EIO: i/o error',
  ],
  [
    "Error invoking remote method 'fs:findUnresolved': InternalError: An internal error caused this command to fail.\n\nPlease file an issue with this error message: Invalid dircache magic file number: DIRX",
    'Invalid dircache magic file number: DIRX',
  ],
  ['/home/author/course', 'The app got no reason'],
])(
  'gives the reason of the failure "%s" without a full path',
  (text, reason) => {
    expect(failureReason(new Error(text))).toBe(reason);
  },
);

it('advises no change of the Git folder when Git refuses a call', () => {
  expect(Object.values(gitRefusals).join(' ')).not.toMatch(
    /delet|remov|reset|\.git/i,
  );
});

it('points to Developer tools for a refused staging step only when needed', () => {
  const error = { status: 'refused', reason: 'noteKept' };
  expect(stagingFailureMessage(error, false)).toContain(
    'Turn on Developer tools in Settings to see Source Control.',
  );
  expect(stagingFailureMessage(error, true)).toBe(gitRefusals.noteKept);
  expect(stagingFailureMessage({ ...error, reason: 'indexBusy' }, false)).toBe(
    gitRefusals.indexBusy,
  );
});
