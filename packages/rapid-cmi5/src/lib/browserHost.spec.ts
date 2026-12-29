import { execFileSync } from 'child_process';

type Host = {
  config: {
    AUTH_URL?: string;
    KEYCLOAK_URL?: string;
    CMI5_SSO_ENABLED: boolean;
  };
  TestInPlayerDialog: () => unknown;
};

/** Bundles the editor as an app for the browser does, which has none of Node's modules. */
function bundleEditor(): string {
  const options = {
    stdin: {
      contents: `
        export { config } from '@rapid-cmi5/ui';
        export { TestInPlayerDialog } from './design-tools/course-builder/modals/courses/cmi5PlayerTests/TestInPlayerDialog';
      `,
      loader: 'ts',
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'iife',
    globalName: 'host',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NX_PUBLIC_AUTH_URL': '"https://example.com/given"' },
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.ttf': 'empty' },
    outfile: 'host.js',
    write: false,
  };
  return execFileSync(
    process.execPath,
    [
      '-e',
      `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    process.stdout.write(result.outputFiles.find(file => file.path.endsWith('.js')).text);
  `,
    ],
    { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 28 },
  );
}

it('loads in a page without Node modules and without process', () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  // The code gets no process, although Jest gives its own page one.
  const run = new Function('process', `${bundleEditor()}\nreturn host;`);
  const { config, TestInPlayerDialog }: Host = run(undefined);

  expect(TestInPlayerDialog).toEqual(expect.any(Function));
  expect(config.AUTH_URL).toBe('https://example.com/given');
  expect(config.KEYCLOAK_URL).toBeUndefined();
  expect(config.CMI5_SSO_ENABLED).toBe(false);
}, 60_000);
