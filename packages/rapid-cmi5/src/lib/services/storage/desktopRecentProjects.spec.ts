import { GitFS } from './fileSystem';

// The desktop app is replaced where the window calls it.
const getRecentProjects = jest.fn();

beforeEach(() => {
  getRecentProjects.mockReset();
  Reflect.set(window, 'fsApi', { getRecentProjects });
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

it('gives the recent projects of the desktop app', async () => {
  const project = {
    id: 'course',
    name: 'course',
    lastAccessed: '2026-01-01T00:00:00.000Z',
    isValid: true,
  };
  getRecentProjects.mockResolvedValue([project]);

  await expect(new GitFS(true).getRecentProjects()).resolves.toEqual([project]);
});

it('rejects when the desktop app cannot read its list, so the list does not look empty', async () => {
  const logged = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  const cause = new Error(
    "Error invoking remote method 'fs:getRecentProjects': Error: EACCES: /home/author/config.json",
  );
  getRecentProjects.mockRejectedValue(cause);

  await expect(new GitFS(true).getRecentProjects()).rejects.toThrow(
    /^RapidCMI5 could not read its list\. Your projects are not affected\.$/,
  );
  expect(logged).toHaveBeenCalledWith(expect.any(String), cause);
});
