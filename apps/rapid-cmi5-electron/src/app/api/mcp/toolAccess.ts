import { randomBytes } from 'crypto';

/** The address that the tool service listens on, which only this computer can reach. */
export const TOOLS_HOST = '127.0.0.1';

/** The environment variable that holds the password of the tool service. */
export const PASSWORD_VARIABLE = 'RAPIDCMI5_TOOLS_TOKEN';

export function createPassword(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Adds the address of the service to those that an environment names for calls
 * without a proxy, because the calls to it carry the password.
 */
export function directEnvironment(
  env: NodeJS.ProcessEnv,
): Record<string, string> {
  const direct = [env['NO_PROXY'], env['no_proxy'], TOOLS_HOST]
    .filter(Boolean)
    .join(',');
  return { NO_PROXY: direct, no_proxy: direct };
}

/** What an assistant gets in its environment to use the tools. */
export function assistantEnvironment(password: string): Record<string, string> {
  return {
    [PASSWORD_VARIABLE]: password,
    ...directEnvironment(process.env),
  };
}

/**
 * The start of a command line that a login shell runs for an assistant. The
 * login profile runs before it and can name a proxy, so the address of the
 * service is added here again. The shell of the author may be one that does not
 * know this syntax, so another one runs it.
 */
export const directCommandLine = [
  '/bin/sh',
  '-c',
  `NO_PROXY="\${NO_PROXY:+$NO_PROXY,}${TOOLS_HOST}"; no_proxy="\${no_proxy:+$no_proxy,}${TOOLS_HOST}"; export NO_PROXY no_proxy; exec "$@"`,
  'sh',
];
