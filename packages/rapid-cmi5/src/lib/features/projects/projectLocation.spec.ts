import { dateText, dateTimeText } from '../../shared/dateText';
import {
  ago,
  browserEntry,
  day,
  desktopEntry,
  folderEntry,
} from './fixtureHost';
import type { Access } from './projectHost';
import {
  accessText,
  actionErrorText,
  backupText,
  chipText,
  createdText,
  destinationSentence,
  holderText,
  hostNote,
  persistenceText,
  remoteText,
  sameNameContext,
  timeText,
} from './projectLocation';

describe('the place of a project', () => {
  it('names each destination', () => {
    expect(chipText(browserEntry('Onboarding'))).toBe(
      'Kept only in this browser',
    );
    expect(chipText(folderEntry('Networks'))).toBe('Folder · Networks');
    expect(
      chipText(folderEntry('Networks', { access: 'needs-permission' })),
    ).toBe('Folder · needs permission');
    expect(chipText(desktopEntry('Networks'))).toBe(
      'On this computer · Networks',
    );
  });

  it('says what a browser project risks, with the limit of Safari only there', () => {
    const { destination } = browserEntry('Onboarding');
    expect(destinationSentence(destination)).toContain(
      'Clearing site data deletes it.',
    );
    expect(destinationSentence(destination)).not.toContain('Safari');
    expect(destinationSentence(destination)).not.toContain('backup');
    expect(destinationSentence(destination, true)).toContain('seven days');
  });

  it('shows no full path of a desktop project', () => {
    const entry = desktopEntry('Networks');
    expect(destinationSentence(entry.destination)).toBe(
      'Saved in your RapidCMI5 folder as Networks.',
    );
  });

  it('describes each program and what the browser promises', () => {
    expect(hostNote('desktop')).toContain('RapidCMI5 folder');
    expect(hostNote('browser')).toContain('the folder you chose');
    expect(persistenceText({ persisted: true, level: 'ok' })).toContain(
      'will keep',
    );
    expect(persistenceText({ persisted: false, level: 'ok' })).toContain(
      'may remove',
    );
  });
});

describe('times', () => {
  it('reads as a sentence and keeps the full time', () => {
    const opened = ago(day);
    expect(timeText('Opened', opened)).toEqual({
      text: 'Opened yesterday',
      full: `Opened ${dateTimeText(new Date(opened))}`,
    });
  });

  it.each([undefined, '', 'not a date'])('shows nothing for %p', (time) => {
    expect(timeText('Opened', time)).toBeUndefined();
  });

  it('says how the last copy was made', () => {
    const at = ago(3 * day);
    expect(backupText({ at, how: 'requested' }).text).toBe(
      'Backup requested 3 days ago',
    );
    expect(backupText({ at, how: 'saved' }).text).toBe(
      'Backup saved 3 days ago',
    );
    expect(backupText({ at, how: 'pushed' }).text).toBe('Pushed 3 days ago');
    expect(backupText(undefined).text).toBe('No backup yet');
    expect(backupText({ at: 'broken', how: 'saved' }).text).toBe(
      'No backup yet',
    );
  });
});

describe('remotes', () => {
  it.each([
    ['https://git.example.com/a/b.git', 'https://git.example.com/a/b.git'],
    [
      'https://ann:hidden@git.example.com/a.git',
      'https://git.example.com/a.git',
    ],
    ['https://ann@git.example.com:8443/a', 'https://git.example.com:8443/a'],
    [
      'https://git.example.com/a.git?key=hidden#x',
      'https://git.example.com/a.git',
    ],
    ['https://ann:hid@den@git.example.com/a', 'https://git.example.com/a'],
    [
      'https://ann:hidden@git.example.com:port/a',
      'https://git.example.com:port/a',
    ],
    ['https://ann/hid:den@git.example.com/a', 'https://git.example.com/a'],
    ['https://ann:hid den@git.example.com/a', 'https://git.example.com/a'],
    ['git@git.example.com:a/b.git', 'git.example.com:a/b.git'],
    ['ssh://git@git.example.com/a.git', 'ssh://git.example.com/a.git'],
  ])('shows %s without what could sign in', (remote, shown) => {
    expect(remoteText(remote)).toBe(shown);
  });

  it('tells projects of the same name apart in a fixed order', () => {
    const entry = folderEntry('Networks', {
      remoteUrl: 'https://ann:hidden@git.example.com/a.git',
      createdAt: ago(2 * day),
      addedAt: ago(day),
    });
    expect(sameNameContext(entry)).toEqual([
      'https://git.example.com/a.git',
      expect.stringMatching(/^Created /),
      expect.stringMatching(/^Added /),
    ]);
    expect(sameNameContext(folderEntry('Networks'))).toEqual([]);
  });
});

describe('problems', () => {
  const text = (access: Access, detail?: string) =>
    accessText(folderEntry('Networks', { access, accessDetail: detail }));

  it('gives every reason its own words', () => {
    expect(text('ready')).toBeUndefined();
    expect(text('needs-permission')).toBeUndefined();
    expect(text('denied')).toContain('Permission denied');
    expect(text('unavailable', 'the disk is busy')).toBe(
      'This folder is unavailable: the disk is busy',
    );
    expect(text('unavailable')).toBe('This folder is unavailable.');
    expect(text('stalled')).toContain('did not answer in time');
    expect(text('unreadable', 'its files are damaged')).toBe(
      "Can't open Networks: its files are damaged",
    );
    expect(text('incomplete')).toContain('never finished');
    expect(text('open-elsewhere')).toBe(
      'This folder is open in another RapidCMI5.',
    );
  });

  it('names both causes of a missing folder and when it was last opened', () => {
    const lastOpened = ago(12 * day);
    const missing = accessText(
      folderEntry('Networks', { access: 'not-found', lastOpened }),
    );
    expect(missing).toContain(
      `Not found · last opened ${dateText(new Date(lastOpened))}`,
    );
    expect(missing).toContain('moved, or its drive may not be connected');
    expect(text('not-found')).toMatch(/^Not found\. /);
  });

  it('points a browser project held by another tab to Take over', () => {
    expect(
      accessText(browserEntry('Onboarding', { access: 'open-elsewhere' })),
    ).toMatch(/Another tab.*read-only.*Take over/);
  });

  it('prefers the words of the host for a failed action', () => {
    expect(
      actionErrorText("Couldn't open Networks", { reason: 'stalled' }),
    ).toBe("Couldn't open Networks: it did not answer in time");
    expect(
      actionErrorText("Couldn't open Networks", {
        reason: 'other',
        detail: 'the disk is full',
      }),
    ).toBe("Couldn't open Networks: the disk is full");
  });

  it.each([
    [
      'clone of https://ann:hidden@git.example.com/a.git?key=hidden failed',
      'clone of https://git.example.com/a.git failed',
    ],
    [
      'cannot reach "https://ann:hid@den@git.example.com/a".',
      'cannot reach "https://git.example.com/a".',
    ],
    [
      'https://ann:12/hidden@git.example.com/a refused',
      'https://git.example.com/a refused',
    ],
    [
      'https://ann:hid den@git.example.com/a refused',
      'https://git.example.com/a refused',
    ],
    [
      'https://ann:hid\nden, "or" (more)@git.example.com/a refused',
      'https://git.example.com/a refused',
    ],
    [
      'https://ann/hid:den@git.example.com/a refused',
      'https://git.example.com/a refused',
    ],
    [
      'https://ann:hid https://den@git.example.com/a refused',
      'https://git.example.com/a refused',
    ],
    ['https://ann:hidden refused', 'an address refused'],
    [
      'https://ann:hid d@en@git.example.com/a refused',
      'https://git.example.com/a refused',
    ],
    [
      'https://ann:hidden@git.example.com/a refused, write to help@example.com',
      'https://git.example.com/a refused, write to help@example.com',
    ],
    [
      'https://ann:hid den@git.example.com/a refused, write to help@example.com',
      'https://git.example.com/a refused, write to help@example.com',
    ],
    [
      'https://ann:hidden@git.example.com/a moved to https://bo:hidden@git.example.org/b',
      'https://git.example.com/a moved to https://git.example.org/b',
    ],
    ['ann:hidden@host refused', 'host refused'],
    ['cannot reach "ann:hid@d/en@host".', 'cannot reach "host".'],
    ['https://an n:hidden@host/a refused', 'https://host/a refused'],
    ['https://ann:12 den@host/a refused', 'https://host/a refused'],
    ['https://ann:12/hid den@host/a refused', 'https://host/a refused'],
    ['https://ann: hid den@host/a refused', 'https://host/a refused'],
    ['https://ann://hid den@host/a refused', 'https://host/a refused'],
    [
      'https://ann:hidden@classroom:8443/a refused, write to help@example.com',
      'https://classroom:8443/a refused, write to help@example.com',
    ],
    [
      'https://ann:hidden@localhost/a refused, write to help@example.com',
      'https://localhost/a refused, write to help@example.com',
    ],
    [
      'https://ann:hidden@[::1]/a refused, write to help@example.com',
      'https://[::1]/a refused, write to help@example.com',
    ],
    ['https://ann:p@ss/w@host/a refused', 'https://host/a refused'],
    ['https://ann:p@ss w@host/a refused', 'https://host/a refused'],
    ['https://hid/den@host/a refused', 'https://host/a refused'],
    [
      'https://git.example.com/a moved to https://bo:hid den@git.example.org/b',
      'https://git.example.com/a moved to https://git.example.org/b',
    ],
    [
      'https://git.example.com:8443/a refused, write to help@example.com',
      'https://example.com/',
    ],
  ])('shows "%s" without what could sign in', (detail, shown) => {
    expect(
      actionErrorText("Couldn't open Networks", { reason: 'other', detail }),
    ).toBe(`Couldn't open Networks: ${shown}`);
    expect(text('unavailable', detail)).toBe(
      `This folder is unavailable: ${shown}`,
    );
    expect(text('unreadable', detail)).toBe(`Can't open Networks: ${shown}`);
  });

  it.each([
    'https://git.example.com/a refused, write to help@example.com',
    "cannot reach 'https://git.example.com/a': write to help@example.com",
    'https://git.example.com/a refused: write to help@example.com',
    'https://git.example.com:8443/a refused',
    'http://[::1]:8443/a refused',
    'the lock belongs to ann: write to ann@example.com',
    'RC5.yaml: line 4 is wrong',
  ])('keeps "%s" as it is, since nothing in it could sign in', (detail) => {
    expect(
      actionErrorText("Couldn't open Networks", { reason: 'other', detail }),
    ).toBe(`Couldn't open Networks: ${detail}`);
  });

  it('names the program that holds a folder and what was left behind', () => {
    const lastSeen = ago(60_000);
    expect(holderText({ host: 'classroom-pc', lastSeen })).toBe(
      `This folder is open in RapidCMI5 on classroom-pc, last seen ${dateTimeText(new Date(lastSeen))}`,
    );
    expect(holderText({ host: 'classroom-pc', lastSeen: '' })).toBe(
      'This folder is open in RapidCMI5 on classroom-pc',
    );
    expect(
      createdText({
        name: 'Networks',
        destination: { kind: 'folder', folderName: 'Networks' },
        parts: ['a Git copy', '2 files'],
      }),
    ).toBe('Networks in the folder Networks holds a Git copy, 2 files.');
  });
});
