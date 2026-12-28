import { editorAddress } from './editorPage';
import {
  checkPlayerAddress,
  isEditorNavigation,
  outsideLink,
} from './editorLinks';

describe('outside links', () => {
  test('keeps the path, port, query and fragment of a web link', () => {
    expect(outsideLink('HTTPS://Example.com:8443/a b?id=2#part')).toBe(
      'https://example.com:8443/a%20b?id=2#part',
    );
  });

  test('keeps the recipient and subject of a mail link', () => {
    const mail = 'mailto:author@example.com?subject=Lesson%201';
    expect(outsideLink(mail)).toBe(mail);
    expect(() => checkPlayerAddress(mail)).toThrow('HTTP or HTTPS');
  });

  test('lets the author choose a recipient in the mail program', () => {
    const mail = 'mailto:?subject=Lesson';
    expect(outsideLink(mail)).toBe(mail);
    expect(() => checkPlayerAddress(mail)).toThrow('HTTP or HTTPS');
  });

  for (const url of [
    'http://localhost:4201/index.html',
    'https://example.com/',
  ]) {
    test(`accepts ${url} for a lesson and its player`, () => {
      expect(outsideLink(url)).toBe(url);
      expect(() => checkPlayerAddress(url)).not.toThrow();
    });
  }

  for (const value of [
    undefined,
    null,
    3,
    {},
    ['https://example.com/'],
    '',
    'guide.html',
    '//example.com',
    'https://',
    'https:example.com',
    'http://example.com:99999',
    'https://author@example.com',
    'mailto:',
    'mailto://example.com/a',
    'about:blank',
    'file:///lesson.html',
    'data:text/plain,lesson',
    'blob:https://example.com/lesson',
    'javascript:1',
    'other:lesson',
  ]) {
    test(`leaves ${JSON.stringify(value)} unopened`, () => {
      expect(outsideLink(value)).toBeNull();
      expect(() => checkPlayerAddress(value)).toThrow('HTTP or HTTPS');
    });
  }
});

describe('the editor window', () => {
  test('keeps the installed page, including its route', () => {
    const entry = editorAddress(true);
    expect(isEditorNavigation(entry + '?theme=light#lesson', entry, true)).toBe(
      true,
    );
    expect(
      isEditorNavigation(new URL('other.html', entry).href, entry, true),
    ).toBe(false);
    expect(isEditorNavigation(editorAddress(false), entry, true)).toBe(false);
  });

  test('allows the dev server entry and a reload of the active route', () => {
    const entry = new URL(editorAddress(false));
    const route = new URL('/projects?view=all#lesson', entry).href;
    expect(isEditorNavigation(entry.href, '', false)).toBe(true);
    expect(isEditorNavigation(route, route, false)).toBe(true);
    expect(isEditorNavigation(entry.href, route, false)).toBe(true);
    expect(isEditorNavigation(route, entry.href, false)).toBe(false);
    expect(isEditorNavigation('blob:' + entry.href, entry.href, false)).toBe(
      false,
    );
    expect(isEditorNavigation('https://example.com/', entry.href, false)).toBe(
      false,
    );
  });
});
