const path = require('path');
const nxPreset = require('@nx/jest/preset').default;

// The mock path is absolute so that every project finds the same file wherever
// Jest starts and however deep the project sits in the workspace.
const markdownMock = path.join(__dirname, 'test/mock/ReactMarkdownMock.tsx');

module.exports = {
  ...nxPreset,
  workerIdleMemoryLimit: '1GB',
  maxWorkers: '2',
  reporters: [
    'default',
    [
      '@jest-performance-reporter/core',
      {
        errorAfterMs: 1000,
        warnAfterMs: 500,
        logLevel: 'warn',
        maxItems: 10,
        // jsonReportPath: 'performance-report.json',
        // csvReportPath: 'performance-report.csv',
      },
    ],
    path.join(__dirname, 'scripts/ci/test-results-reporter.mjs'),
  ],
  transformIgnorePatterns: [
    'node_modules/(?!remark-gfm|remark-parse|unified|unist-util-visit|react-directive|mdast-util-from-markdown|mdast-util-gfm-footnote)',
    'node_modules/(?!micromark-extension-gfm-footnote).+\\.js$',
    'node_modules/(?!remark-gfm)/index.js',
    'node_modules/(?!react-directive)/index.js',
    'node_modules/(?!@mdx-js/react)/mdx/index.js',
    'node_modules/(?!@mdxeditor)*',
    'node_modules/(?!mui-color-input)*',
    'node_modules/(?!keycloak-js)*',
  ],
  moduleNameMapper: {
    'mui-color-input': markdownMock,
    '@mdx-editor*': markdownMock,
    '@mdxeditor/gurx': markdownMock,
    '@mdx-js*': markdownMock,
    gfmFootnote: markdownMock,
    'unist-util-visit': markdownMock,
    'mdast-util-from-markdown': markdownMock,
    'mdast-util-to-string': markdownMock,
    'mdast-util-gfm-footnote': markdownMock,
    'micromark-extension-gfm-footnote': markdownMock,
    'rehype-katex': markdownMock,
    'remark-*': markdownMock,
    'react-directive': markdownMock,
    'react-markdown': markdownMock,
    'rehype-raw': markdownMock,
    'keycloak-js': 'node_modules/keycloak-js/lib/keycloak.js',
  },
};
