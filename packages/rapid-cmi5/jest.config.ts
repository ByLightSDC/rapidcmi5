/* eslint-disable */
export default {
  displayName: 'rapid-cmi5',
  preset: '../../jest.preset.js',
  globals: {},
  transform: {
    '^(?!.*\\.(js|jsx|ts|tsx|css|json)$)': '@nx/react/plugins/jest',
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/react/babel'] }],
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
  coverageDirectory: '../../../coverage/libs/rapid-cmi5',
  setupFiles: ['./src/setupTests.js'],
};
