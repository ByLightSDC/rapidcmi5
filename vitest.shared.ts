import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin';
import { builtinModules } from 'module';
import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

// Any import whose name matches one of these gets an empty component, as in the
// Jest preset this replaces.
const markdownModules =
  /mui-color-input|@mdx-edito|@mdxeditor\/gurx|@mdx-j|gfmFootnote|unist-util-visit|mdast-util-from-markdown|mdast-util-to-string|micromark-extension-gfm-footnote|rehype-katex|remark|react-directive|react-markdown|rehype-raw/;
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
      // An absolute path is a file that is already found.
      resolveId: (id) =>
        !id.startsWith('/') && markdownModules.test(id)
          ? markdownMock
          : undefined,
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
  // Two packages have a package.json of their own, which would shut out the
  // shared files of the workspace.
  server: { fs: { allow: [__dirname] } },
  test: {
    globals: true,
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    passWithNoTests: true,
    // Hooks run in the order they were written, so Testing Library removes the
    // page before a spec takes back what the page still uses.
    sequence: { hooks: 'list' },
  },
});
