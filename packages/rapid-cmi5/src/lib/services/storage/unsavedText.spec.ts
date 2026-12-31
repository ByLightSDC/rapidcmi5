import saveAs from 'file-saver';
import JSZip from 'jszip';

import {
  copyOpenText,
  downloadTexts,
  hasUnsavedText,
  registerUnsavedText,
  UnsavedText,
} from './unsavedText';

jest.mock('file-saver', () => ({ __esModule: true, default: jest.fn() }));

const writeText = jest.fn().mockResolvedValue(undefined);
let removers: (() => void)[] = [];
const open = { name: 'course/intro/slide.md', text: '# Typed', isOpen: true };

const register = (texts: UnsavedText[], isUnsaved = true) => {
  const remove = registerUnsavedText({
    isUnsaved: () => isUnsaved,
    texts: () => texts,
  });
  removers.push(remove);
  return remove;
};

const readBlob = (blob: Blob) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

/** The file that was offered for download, with its name. */
const download = () => {
  const [blob, name] = jest.mocked(saveAs).mock.calls[0];
  if (!(blob instanceof Blob)) throw new Error('No file was saved.');
  return { blob, name };
};

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  removers.forEach((remove) => remove());
  removers = [];
});

it('asks every editor whether it holds unsaved text', () => {
  expect(hasUnsavedText()).toBe(false);
  register([open], false);
  expect(hasUnsavedText()).toBe(false);
  const remove = register([]);
  expect(hasUnsavedText()).toBe(true);
  remove();
  expect(hasUnsavedText()).toBe(false);
});

it('copies the open document', async () => {
  register([{ name: 'other.md', text: 'Other' }, open]);
  await copyOpenText();
  expect(writeText).toHaveBeenCalledWith('# Typed');
});

it('says so when nothing is open', async () => {
  await expect(copyOpenText()).rejects.toThrow('No document is open.');
  await expect(downloadTexts()).rejects.toThrow('No document is open.');
});

it('downloads a single document under its own name', async () => {
  register([open]);
  await downloadTexts();

  const { blob, name } = download();
  expect(name).toBe('slide.md');
  expect(Buffer.from(await readBlob(blob)).toString()).toBe('# Typed');
});

it('keeps each text in the archive when older slides share a name', async () => {
  register([
    open,
    { name: open.name, text: 'Second' },
    { name: 'course/intro/slide-1.md', text: 'Third' },
  ]);
  await downloadTexts();
  const zip = await JSZip.loadAsync(await readBlob(download().blob));
  expect(await zip.file(open.name)?.async('string')).toBe(open.text);
  expect(await zip.file('course/intro/slide-1.md')?.async('string')).toBe(
    'Third',
  );
  expect(await zip.file('course/intro/slide-2.md')?.async('string')).toBe(
    'Second',
  );
});

it('downloads several documents in one archive', async () => {
  register([open]);
  register([{ name: 'course/intro/next.md', text: 'Next' }]);
  await downloadTexts();

  const { blob, name } = download();
  const zip = await JSZip.loadAsync(await readBlob(blob));
  expect(name).toBe('unsaved-text.zip');
  expect(await zip.file('course/intro/slide.md')?.async('string')).toBe(
    '# Typed',
  );
  expect(await zip.file('course/intro/next.md')?.async('string')).toBe('Next');
});
