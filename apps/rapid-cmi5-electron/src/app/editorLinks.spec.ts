import { editorAddress } from './editorPage';
import { isEditorNavigation, outsideLink, playerOrigin } from './editorLinks';

describe('outside links', () => {
  test('keeps the path, port, query and fragment of a web link', () => {
    expect(outsideLink('HTTPS://Example.com:8443/a b?id=2#part')).toBe(
      'https://example.com:8443/a%20b?id=2#part',
    );
  });

  test('keeps the recipient and subject of a mail link', () => {
    const mail = 'mailto:author@example.com?subject=Lesson%201';
    expect(outsideLink(mail)).toBe(mail);
    expect(() => playerOrigin(mail)).toThrow('HTTP or HTTPS');
  });

  test('lets the author choose a recipient in the mail program', () => {
    const mail = 'mailto:?subject=Lesson';
    expect(outsideLink(mail)).toBe(mail);
    expect(() => playerOrigin(mail)).toThrow('HTTP or HTTPS');
  });

  for (const url of [
    'http://localhost:4201/index.html',
    'https://example.com/',
  ]) {
    test(`accepts ${url} for a lesson`, () => {
      expect(outsideLink(url)).toBe(url);
    });
  }

  for (const [url, origin] of [
    ['http://localhost:4201/course/index.html?a=1', 'http://localhost:4201'],
    ['HTTPS://LOCALHOST/', 'https://localhost'],
    ['http://127.0.0.1:4201/', 'http://127.0.0.1:4201'],
    ['http://[::1]:4201/', 'http://[::1]:4201'],
  ])
    test(`finds the player of this computer at ${url}`, () => {
      expect(playerOrigin(url)).toBe(origin);
    });

  for (const url of [
    'https://example.com/',
    'http://localhost.example.com/',
    'http://127.0.0.1.example.com/',
    'http://192.0.2.1:4201/',
    'http://0.0.0.0:4201/',
  ])
    test(`refuses ${url} for a player`, () => {
      expect(() => playerOrigin(url)).toThrow(
        'only to a player on this computer',
      );
    });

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
      expect(() => playerOrigin(value)).toThrow('HTTP or HTTPS');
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
