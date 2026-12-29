import { test as localTest } from '../local-fs/fixtures';
import { projectWorkflows } from '../project-workflows';

const test = localTest.extend({
  page: async ({ localFolder }, use) => {
    await localFolder.selectFolder(localFolder.folder);
    await use(localFolder.page);
  },
});

const cloneTest = test.extend({ crossOriginGit: true });
test.describe('Web App', () => projectWorkflows(test, cloneTest));
