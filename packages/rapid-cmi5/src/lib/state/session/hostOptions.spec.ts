import { join } from 'path';
import {
  createCompilerHost,
  createProgram,
  flattenDiagnosticMessageText,
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
} from 'typescript';

/** Checks the types of a file that a host of the editor could have. */
function problemsOf(source: string) {
  const root = join(__dirname, '../../../..');
  const { config } = readConfigFile(join(root, 'tsconfig.lib.json'), (file) =>
    sys.readFile(file),
  );
  const { options } = parseJsonConfigFileContent(config, sys, root);
  const name = join(__dirname, 'host.ts');
  const files = createCompilerHost(options);
  const { fileExists, readFile } = files;
  files.fileExists = (file) => file === name || fileExists(file);
  files.readFile = (file) => (file === name ? source : readFile(file));
  const program = createProgram(
    [name],
    { ...options, noEmit: true, composite: false, incremental: false },
    files,
  );
  return program
    .getSemanticDiagnostics(program.getSourceFile(name))
    .map(({ messageText }) => flattenDiagnosticMessageText(messageText, '\n'));
}

const host = (userName: string) => `
  import type {
    Credentials,
    GitUserConfig,
  } from '@rapid-cmi5/cmi5-build-common';
  import type { RapidCmi5Opts } from './RapidCmi5OptsContext';

  export const opts: RapidCmi5Opts = {
    userAuth: {
      userName: ${userName},
      userEmail: 'ada@example.com',
      gitCredentials: { username: 'ada', password: 'x' },
    },
    handleOverrideGlobalGitConfig: (
      config: GitUserConfig | undefined,
      creds: Credentials | undefined,
    ) => [config?.authorName, creds?.username],
  };
`;

it('takes the options of a host that has one Git sign-in for every server', () => {
  expect(problemsOf(host("'Ada'"))).toEqual([]);
  expect(problemsOf(host('1'))).toEqual([
    "Type 'number' is not assignable to type 'string'.",
  ]);
}, 60_000);
