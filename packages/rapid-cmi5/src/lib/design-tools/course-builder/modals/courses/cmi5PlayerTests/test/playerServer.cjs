/**
 * Starts the player's development server for a spec, in a process of its own.
 *
 * Usage: node playerServer.cjs <checkout>
 *
 * It takes the routes from the player's own webpack.config.js, and serves an
 * empty page in place of the player. It sends its port to the parent process,
 * and ends when the parent disconnects.
 */
const path = require('path');
const webpack = require('webpack');
const WebpackDevServer = require('webpack-dev-server');

const checkout = process.argv[2];

// Nx sets this when it only reads a configuration. The steps that need a running
// Nx task are then left out.
globalThis.NX_GRAPH_CREATION = true;

async function start() {
  const projectRoot = 'apps/cc-cmi5-player';
  const configure = require(
    path.join(checkout, projectRoot, 'webpack.config.js'),
  );
  const { devServer } = await configure(
    { module: { rules: [] } },
    {
      options: { root: checkout, projectRoot },
      context: { root: checkout },
    },
  );

  const server = new WebpackDevServer(
    {
      ...devServer,
      host: '127.0.0.1',
      port: 0,
      hot: false,
      client: false,
      webSocketServer: false,
    },
    webpack({
      mode: 'none',
      context: checkout,
      entry: 'data:text/javascript,',
      output: { path: path.join(checkout, 'dist') },
      infrastructureLogging: { level: 'none' },
      stats: 'none',
    }),
  );
  await server.start();
  process.send(server.server.address().port);
}

process.on('disconnect', () => process.exit());
start().catch((error) => {
  console.error(error);
  process.exit(1);
});
