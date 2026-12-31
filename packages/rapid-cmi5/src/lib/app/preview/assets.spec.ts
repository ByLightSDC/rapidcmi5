import JSZip from 'jszip';
import { configuredTheme, packagedTheme, previewAssets } from './assets';

it('reads the default appearance without guessing a launch domain', () => {
  const theme = { contentWidth: 'large' };
  expect(
    configuredTheme({
      locations: [
        { name: 'another', config: { THEME: { contentWidth: 'small' } } },
        { name: 'default', config: { THEME: theme } },
      ],
    }),
  ).toEqual(theme);
  expect(configuredTheme({ locations: [] })).toBeUndefined();
});
it('keeps relative media inside the course and closes temporary addresses', async () => {
  const read = jest.fn(async () => new Blob(['picture']));
  const assets = previewAssets('course', 'course/lakes', read);
  const make = URL.createObjectURL;
  const release = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:picture');
  URL.revokeObjectURL = jest.fn();
  try {
    for (const address of [
      '../../outside',
      '..%2F..%2Foutside',
      '..%5C..%5Coutside',
      'file:///outside',
      '/outside',
      'blob:elsewhere',
      './bad%',
    ]) {
      expect(await assets.resolve(address)).toBe('');
    }
    expect(read).not.toHaveBeenCalled();
    expect(await assets.resolve('./Assets/Images/lake%20one.png')).toBe(
      'blob:picture',
    );
    expect(await assets.resolve('./Assets/Images/lake%20one.png')).toBe(
      'blob:picture',
    );
    expect(read).toHaveBeenCalledWith(
      'course/lakes/Assets/Images/lake one.png',
      'image/png',
    );
    expect(read).toHaveBeenCalledTimes(1);
    const pending = assets.resolve('./other.png');
    assets.release();
    expect(await pending).toBe('');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture');
  } finally {
    URL.createObjectURL = make;
    URL.revokeObjectURL = release;
  }
});

it('uses the logo packaged with the player for the organisation theme', async () => {
  const archive = new JSZip();
  const light = { relativePath: './assets/sun.png' };
  const dark = { relativePath: 'https://example.com/moon.png' };
  const config = {
    locations: [
      { name: 'default', config: { THEME: { logo: { light, dark } } } },
    ],
  };
  archive.file('cfg.json', JSON.stringify(config));
  archive.file('assets/sun.png', 'sun');
  expect((await packagedTheme(archive))?.logo).toEqual({
    light: { relativePath: 'data:image/png;base64,c3Vu' },
    dark,
  });
});

describe('a file that a link of the lesson names', () => {
  const make = URL.createObjectURL;
  let opened: { href: string; target: string; rel: string; download: string }[];
  beforeEach(() => {
    opened = [];
    URL.createObjectURL = () => 'blob:file';
    jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        const { href, target, rel, download } = this;
        opened.push({ href, target, rel, download });
      });
  });
  afterEach(() => {
    URL.createObjectURL = make;
    Reflect.deleteProperty(window, 'fsApi');
    jest.restoreAllMocks();
  });
  const files = () =>
    previewAssets('course', 'course/lakes', async (path, type) =>
      path.includes('missing') ? null : new Blob([path], { type }),
    );
  const inTab = {
    href: 'blob:file',
    target: '_blank',
    rel: 'noopener',
    download: '',
  };
  const saved = { href: 'blob:file', target: '', rel: '' };

  it('opens a document in a new tab', async () => {
    expect(await files().openFile('./guide.pdf#page=2', false)).toBe(undefined);
    expect(opened).toEqual([inTab]);
  });

  it.each([
    ['a download', './guide.pdf', true, 'guide.pdf'],
    ['a type no browser shows', './my%20map.zip', false, 'my map.zip'],
  ])('saves %s', async (_, address, save, download) => {
    expect(await files().openFile(address, save)).toBe(undefined);
    expect(opened).toEqual([{ ...saved, download }]);
  });

  it('saves every file in the desktop app', async () => {
    Reflect.set(window, 'fsApi', {});
    await files().openFile('./guide.pdf', false);
    expect(opened).toEqual([{ ...saved, download: 'guide.pdf' }]);
  });

  it.each(['./page.html', './page.xhtml', 'page.HTM?x=1', './lake.svg'])(
    'explains that %s opens only for the learner',
    async (address) => {
      expect(await files().openFile(address, false)).toContain('published');
      expect(opened).toEqual([]);
    },
  );

  it.each(['./missing.pdf', '../../../outside.pdf', '/guide.pdf', '?x=1', ''])(
    'explains that "%s" is not in the course',
    async (address) => {
      expect(await files().openFile(address, false)).toContain(
        'not in the course',
      );
      expect(opened).toEqual([]);
    },
  );

  it('does nothing after Preview has closed', async () => {
    const closing = files();
    const opening = closing.openFile('./guide.pdf', false);
    closing.release();
    expect(await opening).toBe(undefined);
    expect(opened).toEqual([]);
  });
});
