import { randomBytes } from 'crypto';

/** The address that the tool service listens on, which only this computer can reach. */
export const TOOLS_HOST = '127.0.0.1';

/** The environment variable that holds the password of the tool service. */
export const PASSWORD_VARIABLE = 'RAPIDCMI5_TOOLS_TOKEN';

export function createPassword(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * What an assistant gets in its environment to use the tools. Its calls to the
 * service carry the password, so they go straight there and never to a proxy.
 */
export function assistantEnvironment(password: string): Record<string, string> {
  const direct = [process.env['NO_PROXY'], process.env['no_proxy'], TOOLS_HOST]
    .filter(Boolean)
    .join(',');
  return {
    [PASSWORD_VARIABLE]: password,
    NO_PROXY: direct,
    no_proxy: direct,
  };
}
