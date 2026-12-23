import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { setImmediate } from 'timers';
import webpack, { Configuration } from 'webpack';

// Nx passes its own config to the app's function. The test passes a small one,
// so only the app's rules decide what happens to the font stylesheet.
jest.mock('@nx/webpack', () => ({
  composePlugins: (...plugins: unknown[]) => plugins[plugins.length - 1],
  withNx: () => undefined,
}));
jest.mock('@nx/react', () => ({ withReact: () => undefined }));

const appConfig = jest.requireActual<(config: Configuration) => Configuration>(
  '../../../webpack.config',
);

const source = join(__dirname, '../..');
const brandFonts = join(__dirname, '../../../../../assets/brand/fonts');

describe('the font stylesheet in the build', () => {
  let output: string;

  // Webpack needs this Node timer, which the browser environment leaves out.
  beforeAll(() => Object.assign(global, { setImmediate }));

  beforeEach(() => {
    output = mkdtempSync(join(tmpdir(), 'editor-fonts-'));
  });

  afterEach(() => {
    rmSync(output, { recursive: true, force: true });
    document.head.replaceChildren();
  });

  it('gives the page the four brand fonts from files in the build', async () => {
    const { module } = appConfig({
      module: { rules: [] },
      resolve: { extensions: [] },
    });

    await new Promise<void>((done, fail) => {
      webpack(
        {
          mode: 'production',
          context: source,
          entry: { main: './assets/fonts/stylesheet.css' },
          output: { path: output, publicPath: '' },
          module,
        },
        (error, stats) => {
          if (error) fail(error);
          else if (stats?.hasErrors()) fail(new Error(stats.toString()));
          else done();
        },
      );
    });

    // The bundle puts the rules into the page, so the page is what is read.
    const bundle = document.createElement('script');
    bundle.textContent = readFileSync(join(output, 'main.js'), 'utf8');
    document.head.append(bundle);
    const css = Array.from(
      document.querySelectorAll('style'),
      (style) => style.textContent,
    ).join('');
    const fonts = (css.match(/@font-face\s*{[^}]*}/g) ?? []).map((rule) => {
      const value = (pattern: RegExp) => pattern.exec(rule)?.[1] ?? '';
      return {
        name: `${value(/font-family:\s*["']?(\w+)/)}-${value(/font-weight:\s*(\d+)/)}`,
        address: value(/url\(["']?([^"')]+)/),
        addresses: rule.match(/url\(|local\(/g)?.length,
      };
    });

    expect(fonts.map(({ name }) => name).sort()).toEqual([
      'Inter-400',
      'Inter-500',
      'Inter-600',
      'Manrope-600',
    ]);
    for (const { name, address, addresses } of fonts) {
      expect(addresses).toBe(1);
      const file = new URL(address, document.baseURI).pathname.slice(1);
      expect(readdirSync(output)).toContain(file);
      expect(
        readFileSync(join(output, file)).equals(
          readFileSync(join(brandFonts, `${name}.woff2`)),
        ),
      ).toBe(true);
    }
  });
});
