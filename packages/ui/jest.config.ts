/* eslint-disable */
export default {
  displayName: 'ui-components-branded',
  preset: '../../jest.preset.js',
  transform: {
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
    '^.+\\.svg$': '<rootDir>/svgTransform.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(ol|@mdxeditor|mdast-util-highlight-mark|mdast-util-gfm-footnote|devlop|micromark-util-normalize-identifier)/)',
  ],
  moduleNameMapper: {
    // The shared preset maps this serializer to a React component.
    'mdast-util-gfm-footnote':
      '<rootDir>/../../node_modules/mdast-util-gfm-footnote/index.js',
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  coverageDirectory: '../../../coverage/packages/ui/',
  coveragePathIgnorePatterns: [
    '/node_modules/',
    // Only specs use this helper, so it says nothing about the product code.
    '/bugCases/editorHarness[.]spec[.]helper[.]ts$',
  ],
  setupFiles: ['./src/setupTests.js'],
};
