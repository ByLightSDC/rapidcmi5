const rootMain = require('../../../.storybook/main');

module.exports = {
  ...rootMain,
  stories: ['../src/app/**/*.stories.@(ts|tsx)'],
  addons: [...rootMain.addons, '@nx/react/plugins/storybook'],

  babel: async (options) => ({
    ...options,
    presets: [
      ...(options.presets || []),
      '@babel/preset-typescript',
      ['@babel/preset-react', { runtime: 'automatic' }],
    ],
    plugins: options.plugins || [],
  }),
};
