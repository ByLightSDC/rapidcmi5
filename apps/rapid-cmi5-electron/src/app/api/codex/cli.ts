import { type WebContents } from 'electron';

import {
  inputToSession,
  resizeSession,
  startCommandSession,
  stopAllSessionsForWebContents,
  stopSession,
  type StartOptions,
} from '../claude/cli';
import { PASSWORD_VARIABLE } from '../mcp/toolAccess';

export type CodexStartOptions = StartOptions;

/** What the author reads when Codex ends at once, below what Codex itself says. */
const startFailure =
  'Codex did not start with the tools of RapidCMI5. If it names a settings file above, correct that file. Otherwise update Codex.';

/**
 * The start options that tell Codex where the tools are, for this session only.
 * They name the variable of the password and never the password. The third one
 * replaces the password in the environment that Codex gives its commands, and
 * only there. The last one stops Codex from saving its environment in a file.
 * No value needs quotes, because Codex takes what is not TOML as text.
 */
export function toolOptions(url: string): string[] {
  return [
    `mcp_servers.rapidcmi5.url=${url}`,
    `mcp_servers.rapidcmi5.bearer_token_env_var=${PASSWORD_VARIABLE}`,
    `shell_environment_policy.set.${PASSWORD_VARIABLE}=none`,
    'features.shell_snapshot=false',
  ].flatMap((setting) => ['-c', setting]);
}

/** Starts Codex, with the tools of the app when they are given. */
export function startCodexSession(
  webContents: WebContents,
  opts: Omit<CodexStartOptions, 'command' | 'args'> = {},
  tools?: { url: string; env: Record<string, string> },
): { sessionId: string } {
  return tools
    ? startCommandSession(
        webContents,
        'codex',
        'codex',
        { ...opts, args: toolOptions(tools.url) },
        { env: tools.env, startFailure },
      )
    : startCommandSession(webContents, 'codex', 'codex', opts);
}

export {
  inputToSession,
  resizeSession,
  stopAllSessionsForWebContents,
  stopSession,
};
