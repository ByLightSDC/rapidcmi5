const { merge } = require('webpack-merge');
const { composePlugins, withNx } = require('@nx/webpack');
const { withReact } = require('@nx/react');
const fs = require('fs');
const path = require('path');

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
            'env-config.js',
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

const AdmZip = require('adm-zip');

const TEST_DIR = path.resolve(__dirname, 'src/test');
const TEST_CONFIG_PATH = path.join(TEST_DIR, 'au', 'config.json');
const TEST_ASSETS_PATH = path.join(TEST_DIR, 'au', 'Assets');
const TEST_RC5_YAML_PATH = path.join(TEST_DIR, 'RC5.yaml');
const TEST_COURSE_ASSETS_PATH = path.join(TEST_DIR, 'Assets');

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
}
// Nx plugins for webpack.
module.exports = composePlugins(withNx(), withReact(), (config) => {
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
      // Allow cross-origin requests from the editor dev server (localhost:4200)
      headers: { 'Access-Control-Allow-Origin': '*' },
      setupMiddlewares: (middlewares, devServer) => {
        // Redirect root → app's public path so bare localhost:4200 works.
        devServer.app.get('/', (_req, res) => res.redirect(PUBLIC_PATH));

        // Serve test fixtures from the parent of the player URL so:
        //   /course/blocks/name/RC5.yaml       -> src/test/RC5.yaml
        //   /course/blocks/name/au/config.json -> src/test/au/config.json
        //   /course/blocks/name/au/Assets/...  -> src/test/au/Assets/...
        // Mounted in setupMiddlewares so it runs before historyApiFallback
        // (which would otherwise rewrite unknown paths to index.html).
        devServer.app.use(
          '/course/blocks/name',
          require('express').static(TEST_DIR),
        );

        // CORS preflight for all dev endpoints
        devServer.app.use((req, res, next) => {
          if (req.method === 'OPTIONS') {
            setCors(res);
            res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            return res.sendStatus(204);
          }
          next();
        });

        // POST /test-config — fast path, no assets (content-only lessons)
        // Body: raw AU JSON string
        devServer.app.post('/test-config', (req, res) => {
          setCors(res);
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', () => {
            try {
              JSON.parse(body); // validate
              // Create the config's parent (src/test/au), not just src/test —
              // otherwise writeFileSync throws ENOENT when au/ is absent
              // (e.g. fresh clone or after a clean).
              fs.mkdirSync(path.dirname(TEST_CONFIG_PATH), { recursive: true });
              fs.writeFileSync(TEST_CONFIG_PATH, body, 'utf-8');
              res.json({ success: true });
            } catch (err) {
              res.status(400).json({ success: false, error: err.message });
            }
          });
        });

        // POST /upload-lesson-zip — full path with assets, zip bytes sent directly from browser
        // Query params:
        //   lessonDirPath — path inside zip to the lesson folder
        //                   (e.g. "compiled_course/blocks/sandbox/intro")
        //   courseDirPath — optional path inside zip to the course root
        //                   (e.g. "compiled_course/blocks/sandbox"). When provided,
        //                   RC5.yaml and the course-level Assets/ are also extracted
        //                   into TEST_DIR.
        // Body: raw zip bytes (application/octet-stream)
        devServer.app.post('/upload-lesson-zip', (req, res) => {
          setCors(res);
          const lessonDirPath = req.query['lessonDirPath'];
          const courseDirPath = req.query['courseDirPath'];
          if (!lessonDirPath) {
            return res.status(400).json({
              success: false,
              error: 'lessonDirPath query param is required',
            });
          }

          const chunks = [];
          req.on('data', (chunk) => {
            chunks.push(chunk);
          });
          req.on('end', () => {
            try {
              const zipBuffer = Buffer.concat(chunks);
              const zip = new AdmZip(zipBuffer);

              // Extract config.json
              const configEntry = zip.getEntry(`${lessonDirPath}/config.json`);
              if (!configEntry) {
                return res.status(400).json({
                  success: false,
                  error: `config.json not found at ${lessonDirPath}/config.json in zip`,
                });
              }
              // Create the config's parent (src/test/au), not just src/test.
              fs.mkdirSync(path.dirname(TEST_CONFIG_PATH), { recursive: true });
              fs.writeFileSync(
                TEST_CONFIG_PATH,
                configEntry.getData().toString('utf-8'),
                'utf-8',
              );

              // Extract Assets/ folder if present
              const assetsPrefix = `${lessonDirPath}/Assets/`;
              const assetEntries = zip
                .getEntries()
                .filter(
                  (e) => e.entryName.startsWith(assetsPrefix) && !e.isDirectory,
                );
              if (assetEntries.length > 0) {
                fs.rmSync(TEST_ASSETS_PATH, { recursive: true, force: true });
                for (const entry of assetEntries) {
                  const relPath = entry.entryName.slice(assetsPrefix.length);
                  const destPath = path.join(TEST_ASSETS_PATH, relPath);
                  fs.mkdirSync(path.dirname(destPath), { recursive: true });
                  fs.writeFileSync(destPath, entry.getData());
                }
              } else {
                fs.rmSync(TEST_ASSETS_PATH, { recursive: true, force: true });
              }

              let courseAssetsCount = 0;
              let rc5YamlExtracted = false;
              if (courseDirPath) {
                const rc5Entry = zip.getEntry(`${courseDirPath}/RC5.yaml`);
                if (rc5Entry) {
                  fs.writeFileSync(
                    TEST_RC5_YAML_PATH,
                    rc5Entry.getData().toString('utf-8'),
                    'utf-8',
                  );
                  rc5YamlExtracted = true;
                } else {
                  fs.rmSync(TEST_RC5_YAML_PATH, { force: true });
                }

                const courseAssetsPrefix = `${courseDirPath}/Assets/`;
                const courseAssetEntries = zip
                  .getEntries()
                  .filter(
                    (e) =>
                      e.entryName.startsWith(courseAssetsPrefix) &&
                      !e.isDirectory,
                  );
                fs.rmSync(TEST_COURSE_ASSETS_PATH, {
                  recursive: true,
                  force: true,
                });
                for (const entry of courseAssetEntries) {
                  const relPath = entry.entryName.slice(
                    courseAssetsPrefix.length,
                  );
                  const destPath = path.join(TEST_COURSE_ASSETS_PATH, relPath);
                  fs.mkdirSync(path.dirname(destPath), { recursive: true });
                  fs.writeFileSync(destPath, entry.getData());
                }
                courseAssetsCount = courseAssetEntries.length;
              }

              res.json({
                success: true,
                assetsCount: assetEntries.length,
                courseAssetsCount,
                rc5YamlExtracted,
              });
            } catch (err) {
              res.status(500).json({ success: false, error: err.message });
            }
          });
        });

        // POST /load-course-zip — full path with assets (Electron/disk path variant)
        // Body JSON: { zipPath: string, lessonDirPath: string }
        //   zipPath       — absolute path to the exported zip on disk (e.g. C:\Users\...\Downloads\sandbox.zip)
        //   lessonDirPath — path inside zip to the lesson folder
        //                   (e.g. "compiled_course/blocks/sandbox/intro")
        devServer.app.post('/load-course-zip', (req, res) => {
          setCors(res);
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', () => {
            try {
              const { zipPath, lessonDirPath } = JSON.parse(body);

              if (!zipPath || !lessonDirPath) {
                return res.status(400).json({
                  success: false,
                  error: 'zipPath and lessonDirPath are required',
                });
              }
              if (!fs.existsSync(zipPath)) {
                return res
                  .status(400)
                  .json({ success: false, error: `Zip not found: ${zipPath}` });
              }

              const zip = new AdmZip(zipPath);

              // Extract config.json
              const configEntry = zip.getEntry(`${lessonDirPath}/config.json`);
              if (!configEntry) {
                return res.status(400).json({
                  success: false,
                  error: `config.json not found at ${lessonDirPath}/config.json in zip`,
                });
              }
              // Create the config's parent (src/test/au), not just src/test.
              fs.mkdirSync(path.dirname(TEST_CONFIG_PATH), { recursive: true });
              fs.writeFileSync(
                TEST_CONFIG_PATH,
                configEntry.getData().toString('utf-8'),
                'utf-8',
              );

              // Extract Assets/ folder if present
              const assetsPrefix = `${lessonDirPath}/Assets/`;
              const assetEntries = zip
                .getEntries()
                .filter(
                  (e) => e.entryName.startsWith(assetsPrefix) && !e.isDirectory,
                );
              if (assetEntries.length > 0) {
                fs.rmSync(TEST_ASSETS_PATH, { recursive: true, force: true });
                for (const entry of assetEntries) {
                  const relPath = entry.entryName.slice(assetsPrefix.length);
                  const destPath = path.join(TEST_ASSETS_PATH, relPath);
                  fs.mkdirSync(path.dirname(destPath), { recursive: true });
                  fs.writeFileSync(destPath, entry.getData());
                }
              } else {
                // No assets in this lesson — clear stale assets from previous run
                fs.rmSync(TEST_ASSETS_PATH, { recursive: true, force: true });
              }

              res.json({ success: true, assetsCount: assetEntries.length });
            } catch (err) {
              res.status(500).json({ success: false, error: err.message });
            }
          });
        });

        return middlewares;
      },
    },
  });
  return theConfig;
});
