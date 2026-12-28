import { createFsFromVolume, Volume } from 'memfs';
import { GitFS } from './fileSystem';

describe('Moving a lesson in a browser local folder', () => {
  const repo = '/localFileSystem/project';
  const source = repo + '/lesson';
  const target = repo + '/new';
  const image = Buffer.from([0, 255, 128, 1]);
  const storage = new GitFS();
  const fs = createFsFromVolume(new Volume());
  storage.fs = fs;
  const move = () => storage.mvFile(repo, 'lesson', 'new');

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fs.mkdirSync(source + '/assets/empty', { recursive: true });
    fs.writeFileSync(source + '/assets/image.png', image);
    fs.writeFileSync(source + '/slide.md', 'text');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(repo, { recursive: true });
  });

  const checkFiles = (dir: string) => {
    expect(fs.readFileSync(dir + '/assets/image.png')).toEqual(image);
    expect(fs.readFileSync(dir + '/slide.md', 'utf8')).toBe('text');
    expect(fs.statSync(dir + '/assets/empty').isDirectory()).toBe(true);
  };

  it('moves raw bytes and empty directories without calling rename', async () => {
    const rename = jest.spyOn(fs.promises, 'rename');
    await move();
    expect(rename).not.toHaveBeenCalled();
    checkFiles(target);
    expect(fs.existsSync(source)).toBe(false);
  });

  it('removes the partial copy when the second write fails', async () => {
    const write = fs.promises.writeFile.bind(fs.promises);
    jest
      .spyOn(fs.promises, 'writeFile')
      .mockImplementationOnce(write)
      .mockRejectedValueOnce(new Error('Disk full'));
    await expect(move()).rejects.toThrow('Disk full');
    checkFiles(source);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('rejects a write that silently truncated a file', async () => {
    jest
      .spyOn(fs.promises, 'writeFile')
      .mockImplementationOnce(async (file) => {
        fs.writeFileSync(String(file), '');
      });
    // The copy could also be a newer save, so it is named and not removed.
    await expect(move()).rejects.toThrow('"new/slide.md": kept');
    checkFiles(source);
    expect(fs.readdirSync(target)).toContain('slide.md');
  });

  it('restores files if removal stops partway through the source', async () => {
    const unlink = fs.promises.unlink.bind(fs.promises);
    jest
      .spyOn(fs.promises, 'unlink')
      .mockImplementationOnce(unlink)
      .mockRejectedValueOnce(new Error('Access denied'));
    await expect(move()).rejects.toThrow('Access denied');
    checkFiles(source);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('rejects a missing source', async () => {
    await expect(storage.mvFile(repo, 'missing', 'new')).rejects.toThrow();
    expect(fs.existsSync(target)).toBe(false);
  });

  it('keeps the verified copy if the source cannot be restored', async () => {
    const unlink = fs.promises.unlink.bind(fs.promises);
    jest
      .spyOn(fs.promises, 'unlink')
      .mockImplementationOnce(unlink)
      .mockImplementationOnce(async () => {
        jest
          .spyOn(fs.promises, 'writeFile')
          .mockRejectedValue(new Error('Disk full'));
        throw new Error('Access denied');
      });
    await expect(move()).rejects.toThrow('new');
    checkFiles(target);
  });

  it('rejects a damaged copy even when the size matches', async () => {
    jest
      .spyOn(fs.promises, 'writeFile')
      .mockImplementationOnce(async (file) => {
        fs.writeFileSync(String(file), Buffer.alloc(4));
      });
    // The copy could also be a newer save, so it is named and not removed.
    await expect(move()).rejects.toThrow('"new/slide.md": kept');
    checkFiles(source);
    expect(fs.readdirSync(target)).toContain('slide.md');
  });

  it('does not rely on mkdir to reject an existing local directory', async () => {
    fs.mkdirSync(target);
    const mkdir = jest.spyOn(fs.promises, 'mkdir');
    mkdir.mockResolvedValueOnce(undefined);
    await expect(move()).rejects.toThrow();
    expect(mkdir).not.toHaveBeenCalled();
    checkFiles(source);
  });

  it('never cleans up a pre-existing destination', async () => {
    fs.mkdirSync(target);
    fs.writeFileSync(target + '/other', 'keep');
    await expect(move()).rejects.toThrow();
    expect(fs.readFileSync(target + '/other', 'utf8')).toBe('keep');
    checkFiles(source);
  });
});
