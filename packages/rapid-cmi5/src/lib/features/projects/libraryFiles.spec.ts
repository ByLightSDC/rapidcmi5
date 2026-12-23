import { join } from 'path';
import { parseJsonConfigFileContent, readConfigFile, sys } from 'typescript';

it('keeps stories, specs and the fixture host out of the built library', () => {
  const root = join(__dirname, '../../../..');
  const { config } = readConfigFile(join(root, 'tsconfig.lib.json'), (file) =>
    sys.readFile(file),
  );
  const names = parseJsonConfigFileContent(config, sys, root).fileNames.map(
    (file) => file.slice(root.length + 1),
  );
  expect(names).toContain('src/lib/features/projects/RecentProjects.tsx');
  expect(
    names.filter((name) => /\.(stories|spec|test)\.|fixture/i.test(name)),
  ).toEqual([]);
});
