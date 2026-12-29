jest.mock('@rapid-cmi5/cmi5-build-common', () => {
  throw new Error('A package was loaded.');
});

// The preload script of the desktop app takes a function from this file, and so
// contains everything that the file imports. It runs in a sandbox that has no
// modules of Node. A package that needs one would stop the whole script.
it('loads without the shared package', async () => {
  await expect(import('./pullRules')).resolves.toHaveProperty('isRefusedCall');
});
