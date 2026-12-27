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
const workspace = join(__dirname, '../../../../..');
const brandFonts = join(workspace, 'assets/brand/fonts');

// Stands in for every other import of the app. Any name in it can be read and called.
const anyModule =
  'var new Proxy(() => ({ render: () => undefined }), { get: (_target, _name, self) => self })';
const entry = join(source, 'main.tsx');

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
          entry: { main: entry },
          output: { path: output, publicPath: '' },
          module: {
            rules: [
              ...(module?.rules ?? []),
              {
                test: /\.tsx$/,
                loader: 'swc-loader',
                options: {
                  jsc: {
                    parser: { syntax: 'typescript', tsx: true },
                    transform: { react: { runtime: 'automatic' } },
                  },
                },
              },
            ],
          },
          // Only the import by the app decides whether the fonts load.
          externals: ({ contextInfo, request }, done) =>
            contextInfo?.issuer === entry && !request?.includes('/fonts/')
              ? done(undefined, anyModule)
              : done(),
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
      const { origin, pathname } = new URL(address, document.baseURI);
      expect(origin).toBe(window.location.origin);
      const file = pathname.slice(1);
      expect(readdirSync(output)).toContain(file);
      expect(
        readFileSync(join(output, file)).equals(
          readFileSync(join(brandFonts, `${name}.woff2`)),
        ),
      ).toBe(true);
    }
  });

  // The copies carry the licences of the fonts.
  it.each(['rapid-cmi5-electron-frontend', 'rapid-cmi5-electron'])(
    'copies the font folder into the output of %s',
    (app) => {
      const project = JSON.parse(
        readFileSync(join(workspace, 'apps', app, 'project.json'), 'utf8'),
      );
      expect(project.targets.build.options.assets).toContainEqual({
        input: 'apps/rapid-cmi5-electron-frontend/src/assets/fonts',
        glob: '**/*',
        output: 'assets/fonts',
      });
    },
  );
});
