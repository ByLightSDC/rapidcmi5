const { dirname, join, sep } = require('path');

module.exports = (config) => {
  // Bundle all non-native dependencies

  // The program that connects Codex runs beside the app.
  const adapter = require.resolve(
    '@agentclientprotocol/codex-acp/package.json',
  );
  config.entry['codex-adapter'] = join(dirname(adapter), 'dist/index.js');
  // It makes its own `require` while it runs. It looks there for the Codex that
  // it brings along, which the app leaves out: the author has installed Codex, and
  // `overrides` in package.json puts a tiny package in its place.
  config.module.rules.push({
    test: /\.m?js$/,
    include: (file) => file.includes(`${sep}@agentclientprotocol${sep}`),
    parser: { commonjs: false, createRequire: false },
  });

  // Optimize for faster builds
  config.optimization = {
    ...config.optimization,
    minimize: false, // Disable minification for faster builds in dev
  };

  return config;
};
