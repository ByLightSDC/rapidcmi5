import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin';
import { builtinModules } from 'module';
import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { vitestReporters } from './scripts/ci/test-results-reporter.mjs';

// Each of these packages is replaced by one component that shows its children in
// a paragraph. Only the whole package name counts, so a source file with a
// similar name stays real. mdast-util-gfm-footnote is not here, because the
// specs of ui and the editor need the real one.
const markdownModules = new Set([
  '@mdxeditor/gurx',
  'mdast-util-from-markdown',
  'micromark-extension-gfm-footnote',
  'mui-color-input',
  'react-markdown',
  'rehype-katex',
  'rehype-raw',
  'remark-directive',
  'remark-gfm',
  'remark-math',
  'unist-util-visit',
]);
const markdownMock = resolve(__dirname, 'test/mock/ReactMarkdownMock.tsx');

export default defineConfig({
  plugins: [
    {
      // Packages named path, util, buffer and process are installed for the
      // bundlers. A test runs in Node and gets the modules of Node.
      name: 'node-modules-of-node',
      enforce: 'pre',
      resolveId: (id) =>
        builtinModules.includes(id)
          ? { id: `node:${id}`, external: true }
          : undefined,
    },
    {
      name: 'markdown-mock',
      enforce: 'pre',
      resolveId: (id) => (markdownModules.has(id) ? markdownMock : undefined),
    },
    nxViteTsPaths(),
  ],
  resolve: {
    alias: [
      // The package names only a bundler entry, which Vitest does not read.
      {
        find: /^monaco-editor$/,
        replacement: resolve(
          __dirname,
          'node_modules/monaco-editor/esm/vs/editor/editor.api.js',
        ),
      },
    ],
  },
  esbuild: { jsx: 'automatic' },
  // The packages ui and rapid-cmi5 have a package.json of their own. Without
  // this, a run started in their folder cannot load the shared setup file.
  server: { fs: { allow: [__dirname] } },
  test: {
    globals: true,
    reporters: vitestReporters,
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    // Hooks run in the order they were written, so Testing Library removes the
    // page before a spec takes back what the page still uses.
    sequence: { hooks: 'list' },
  },
});
