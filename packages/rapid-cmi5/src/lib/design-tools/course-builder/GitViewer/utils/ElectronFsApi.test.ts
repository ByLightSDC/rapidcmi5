import { electronFs } from './ElectronFsApi';
import { statIfExists } from './fileSystem';

describe('statIfExists on the desktop file system', () => {
  const stat = jest.fn();

  beforeEach(() => {
    stat.mockReset();
    (window as any).fsApi = { stat };
  });

  afterEach(() => {
    delete (window as any).fsApi;
  });

  it('returns null for a path that does not exist', async () => {
    stat.mockResolvedValue(null);

    await expect(statIfExists(electronFs, '/repo/a.md')).resolves.toBeNull();
  });

  it('rejects when the desktop app cannot check the path', async () => {
    stat.mockRejectedValue(
      new Error("Error invoking remote method 'fs:stat': Error: EACCES"),
    );

    await expect(statIfExists(electronFs, '/repo/a.md')).rejects.toThrow(
      'EACCES',
    );
  });
});
