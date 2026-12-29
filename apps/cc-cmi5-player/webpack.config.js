const { merge } = require('webpack-merge');
const { composePlugins, withNx } = require('@nx/webpack');
const { withReact } = require('@nx/react');
const fs = require('fs');
const path = require('path');
const { addTestLesson } = require('./devServer/testLesson');

// The loader must come from the same copy as the plugin that Nx adds.
const MiniCssExtractPlugin = require(
  require.resolve('mini-css-extract-plugin', {
    paths: [require.resolve('@nx/webpack')],
  }),
);

const { version: rc5Version } = require('../../packages/common/package.json');

/*
  This is a manifest just for the player. It supports swapping out the player in the Moodle 
  plugin. 
*/
class PlayerManifestPlugin {
  apply(compiler) {
    compiler.hooks.afterEmit.tapAsync(
      'PlayerManifestPlugin',
      (compilation, callback) => {
        if (compiler.watchMode) return callback();
        const outputPath = compilation.outputOptions.path;
        const manifest = {
          playerVersion: rc5Version,
          buildTimestamp: Math.floor(Date.now() / 1000),
          files: [
            'index.html',
            'cfg.json',
            'favicon.ico',
            '3rdpartylicenses.txt',
          ],
        };
        fs.writeFile(
          path.join(outputPath, 'player-manifest.json'),
          JSON.stringify(manifest, null, 2),
          'utf-8',
          callback,
        );
      },
    );
  }
}

// Only a development build can start the mock server, so only that one gets its worker.
const withMock = (config, { options, context }) => {
  if (context.configurationName === 'development')
    options.assets.push({
      input: path.resolve(__dirname, 'src'),
      glob: 'mockServiceWorker.js',
      output: '.',
    });
  return config;
};

// Nx plugins for webpack.
module.exports = composePlugins(withMock, withNx(), withReact(), (config) => {
  // The font stylesheet names the font files by relative url(). Running it
  // through Nx's default postcss/css-loader chain makes the loader try to resolve
  // those references, which fails on Windows (it mangles the absolute path,
  // dropping the drive letter -> \code\bylight\...). The font files are already
  // copied verbatim into the build by the `assets` array in project.json, so the
  // url()s resolve at runtime. We therefore exclude this stylesheet (and
  // monaco-editor's CSS, same font-resolution problem) from the default CSS rules
  // and handle them with a plain css-loader that leaves url()s untouched.
  const FONT_CSS = /assets[\\/]fonts[\\/]stylesheet\.css$/;
  config.module.rules.forEach((rule) => {
    if (rule.oneOf) {
      rule.oneOf.forEach((oneOfRule) => {
        if (oneOfRule.test && oneOfRule.test.toString().includes('css')) {
          if (Array.isArray(oneOfRule.exclude)) {
            oneOfRule.exclude.push(/monaco-editor/, FONT_CSS);
          } else if (oneOfRule.exclude) {
            oneOfRule.exclude = [oneOfRule.exclude, /monaco-editor/, FONT_CSS];
          } else {
            oneOfRule.exclude = [/monaco-editor/, FONT_CSS];
          }
        }
      });
    }
  });

  // Handle the font stylesheet without postcss; url:false leaves the relative
  // font references as-is (the files are copied as static assets, see above).
  // The rules go into main.css at the package root, beside assets/. An exported
  // lesson page sits in a folder below that, so rules injected into the page
  // would look for the fonts in the wrong place.
  config.module.rules.unshift({
    test: FONT_CSS,
    use: [
      MiniCssExtractPlugin.loader,
      { loader: 'css-loader', options: { url: false } },
    ],
  });

  // Handle monaco-editor CSS without postcss-loader
  config.module.rules.unshift({
    test: /\.css$/,
    include: /monaco-editor/,
    use: ['style-loader', 'css-loader'],
  });

  // Handle font files referenced by monaco-editor
  config.module.rules.push({
    test: /\.(woff|woff2|eot|ttf|otf)$/i,
    type: 'asset/resource',
  });

  config.plugins = config.plugins || [];
  config.plugins.push(new PlayerManifestPlugin());

  const PUBLIC_PATH =
    process.env.NX_PUBLIC_PLAYER_PUBLIC_PATH || '/course/blocks/name/au/';

  const theConfig = merge(config, {
    ignoreWarnings: [/Failed to parse source map/],
    output: {
      // 'auto' resolves lazy chunks relative to the runtime script's own URL.
      // A fixed PUBLIC_PATH only exists on the dev server — in Moodle (and any
      // LMS) the player lives elsewhere, so every lazy chunk (e.g. mermaid)
      // 404'd with "Loading chunk N failed". The dev server still serves under
      // PUBLIC_PATH via devMiddleware below.
      publicPath: 'auto',
    },
    devServer: {
      devMiddleware: { publicPath: PUBLIC_PATH },
      historyApiFallback: { index: `${PUBLIC_PATH}index.html` },
      client: {
        overlay: {
          runtimeErrors: (error) => {
            if (error.message.includes('ResizeObserver')) {
              return false;
            }
            return true;
          },
        },
      },
      // Nx sets a header here that allows every origin. This replaces it, because
      // the test lesson middleware names the origin that may read each answer.
      headers: () => ({}),
      setupMiddlewares: (middlewares, devServer) => {
        // Redirect root → app's public path so bare localhost:4200 works.
        devServer.app.get('/', (_req, res) => res.redirect(PUBLIC_PATH));

        return addTestLesson(middlewares, {
          root: path.resolve(__dirname, 'src/test'),
          editorOrigins: process.env.PLAYER_EDITOR_ORIGINS,
        });
      },
    },
  });
  return theConfig;
});
