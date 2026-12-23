import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { setImmediate } from 'timers';
import webpack, { Configuration, WebpackPluginInstance } from 'webpack';

// Nx passes its own config to the player's function. The test passes a small one,
// so only the player's rules decide what happens to the font stylesheet.
jest.mock('@nx/webpack', () => ({
  composePlugins: (...plugins: unknown[]) => plugins[plugins.length - 1],
  withNx: () => undefined,
}));
jest.mock('@nx/react', () => ({ withReact: () => undefined }));

const playerConfig = jest.requireActual<
  (config: Configuration) => Configuration
>('../../../webpack.config');
// This is the copy that Nx adds to the player's build.
const MiniCssExtractPlugin = jest.requireActual<
  new (options: { filename: string }) => WebpackPluginInstance
>(
  require.resolve('mini-css-extract-plugin', {
    paths: [require.resolve('@nx/webpack')],
  }),
);

const source = join(__dirname, '../..');

describe('the font stylesheet in the build', () => {
  let output: string;

  // Webpack needs this Node timer, which the browser environment leaves out.
  beforeAll(() => Object.assign(global, { setImmediate }));

  beforeEach(() => {
    output = mkdtempSync(join(tmpdir(), 'player-fonts-'));
  });

  afterEach(() => rmSync(output, { recursive: true, force: true }));

  it('goes into main.css, where each address leads to a font file', async () => {
    const { module } = playerConfig({ module: { rules: [] } });

    await new Promise<void>((done, fail) => {
      webpack(
        {
          mode: 'production',
          context: source,
          entry: { main: './assets/fonts/stylesheet.css' },
          output: { path: output },
          module,
          plugins: [new MiniCssExtractPlugin({ filename: '[name].css' })],
        },
        (error, stats) => {
          if (error) fail(error);
          else if (stats?.hasErrors()) fail(new Error(stats.toString()));
          else done();
        },
      );
    });

    expect(readdirSync(output)).toContain('main.css');
    const css = readFileSync(join(output, 'main.css'), 'utf8');
    const files = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(
      ([, url]) => url,
    );
    expect(files).toHaveLength(4);
    // The build copies assets/ beside main.css, and a page in any folder resolves
    // these addresses from the stylesheet and not from itself.
    expect(files.filter((url) => !existsSync(resolve(source, url)))).toEqual(
      [],
    );
  });
});
