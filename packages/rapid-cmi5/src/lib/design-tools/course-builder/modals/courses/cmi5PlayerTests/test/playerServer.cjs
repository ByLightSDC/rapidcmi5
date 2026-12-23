/**
 * Starts the player's development server for a spec, in a process of its own.
 *
 * It runs in the checkout that is its working folder. It takes the routes from
 * the player's own webpack.config.js, and serves an empty page in place of the
 * player. It sends the parent process its port, or the error that stopped it, and
 * ends when the parent disconnects.
 */
const path = require('path');
const webpack = require('webpack');
const WebpackDevServer = require('webpack-dev-server');

const root = process.cwd();

// Nx sets this when it only reads a configuration. The steps that need a running
// Nx task are then left out.
globalThis.NX_GRAPH_CREATION = true;

async function start() {
  const projectRoot = 'apps/cc-cmi5-player';
  const configure = require(path.join(root, projectRoot, 'webpack.config.js'));
  const { devServer } = await configure(
    { module: { rules: [] } },
    { options: { root, projectRoot }, context: { root } },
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
      entry: 'data:text/javascript,',
      infrastructureLogging: { level: 'none' },
      stats: 'none',
    }),
  );
  await server.start();
  process.send(server.server.address().port);
}

process.on('disconnect', () => process.exit());
start().catch((error) => {
  process.send(String(error?.stack ?? error), () => process.exit(1));
});
