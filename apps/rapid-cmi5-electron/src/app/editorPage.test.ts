import path from 'path';
import { pathToFileURL } from 'url';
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
});
