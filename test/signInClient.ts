import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';

/**
 * Loads the real sign-in client, which ships only as an ES module and which the
 * setup of each project replaces. A spec that uses it answers its requests.
 */
export function loadSignInClient(): typeof import('keycloak-js').default {
  const { outputText } = transpileModule(
    readFileSync(
      join(__dirname, '../node_modules/keycloak-js/lib/keycloak.js'),
      'utf8',
    ),
    {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2022,
      },
    },
  );
  const client: { exports: Partial<typeof import('keycloak-js')> } = {
    exports: {},
  };
  new Function('module', 'exports', outputText)(client, client.exports);
  const Keycloak = client.exports.default;
  if (!Keycloak) throw new Error('The sign-in client did not load.');
  return Keycloak;
}
