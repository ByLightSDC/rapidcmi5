import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { editorAddress, isEditorPage } from './editorPage';

const { RENDERER_URL } = process.env;
beforeEach(() => delete process.env.RENDERER_URL);
afterAll(() => {
  if (RENDERER_URL !== undefined) process.env.RENDERER_URL = RENDERER_URL;
});

const indexFile = path.join(
  __dirname,
  '..',
  'rapid-cmi5-electron-frontend',
  'index.html',
);

describe('in development', () => {
  for (const address of [
    'http://localhost:4200/',
    'http://localhost:4200/#/projects?id=1',
  ])
    test(`"${address}" is the editor`, () => {
      expect(isEditorPage(address, false)).toBe(true);
    });

  for (const address of [
    'http://localhost:4201/',
    'http://127.0.0.1:4200/',
    'https://localhost:4200/',
    'http://localhost:4200.example.com/',
    'https://example.com/',
    pathToFileURL(indexFile).href,
    'about:blank',
    '',
  ])
    test(`"${address}" is not the editor`, () => {
      expect(isEditorPage(address, false)).toBe(false);
    });

  test('the server a test names is the editor, and the usual one is not', () => {
    process.env.RENDERER_URL = 'http://127.0.0.1:4310/';

    expect(editorAddress(false)).toBe('http://127.0.0.1:4310/');
    expect(isEditorPage('http://127.0.0.1:4310/index.html', false)).toBe(true);
    expect(isEditorPage('http://localhost:4200/', false)).toBe(false);
  });
});

describe('in the packaged app', () => {
  // The environment of an author's computer does not choose the editor.
  beforeEach(() => (process.env.RENDERER_URL = 'http://localhost:4310/'));

  test('the address the app loads is the editor', () => {
    expect(isEditorPage(editorAddress(true), true)).toBe(true);
    expect(isEditorPage(`${editorAddress(true)}#/projects`, true)).toBe(true);
  });

  for (const address of [
    'http://localhost:4200/',
    'http://localhost:4310/',
    'https://example.com/index.html',
    pathToFileURL(path.join(path.dirname(indexFile), 'other.html')).href,
    `file://host${pathToFileURL(indexFile).pathname}`,
    'file:///a%2Fb/index.html',
    'about:blank',
    '',
  ])
    test(`"${address}" is not the editor`, () => {
      expect(isEditorPage(address, true)).toBe(false);
    });

  for (const folder of [
    '50% off',
    '100%25',
    'my%20apps',
    'my apps',
    'C# apps',
    'what?',
    'Müller 日本',
  ])
    test(`only its own page is the editor in the folder "${folder}"`, () => {
      jest.isolateModules(() => {
        jest.doMock('./constants', () => ({
          ...jest.requireActual('./constants'),
          rendererAppName: path.join(folder, 'frontend'),
        }));
        const installed: typeof import('./editorPage') =
          jest.requireActual('./editorPage');
        const frontend = path.join(__dirname, '..', folder, 'frontend');
        // The window reports its address in the form that URL gives it.
        const page = new URL(installed.editorAddress(true));

        expect(fileURLToPath(page)).toBe(path.join(frontend, 'index.html'));
        expect(installed.isEditorPage(page.href, true)).toBe(true);
        expect(installed.isEditorPage(`${page.href}#/projects`, true)).toBe(
          true,
        );
        for (const other of [
          path.join(frontend, 'other.html'),
          path.join(frontend, 'index.html.html'),
          path.join(__dirname, '..', 'frontend', 'index.html'),
        ])
          expect(installed.isEditorPage(pathToFileURL(other).href, true)).toBe(
            false,
          );
      });
    });
});
