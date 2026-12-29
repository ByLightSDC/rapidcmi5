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
  'Codex did not start. If it names a settings file above, correct that file. Otherwise update Codex.';

/**
 * The start options that every session of Codex gets. Codex starts read-only.
 * Commands that the author always allowed in Codex still run without that limit.
 * The setting replaces the password in the environment that Codex gives its
 * commands, and only there. A session without the tools needs it too: without
 * any setting Codex gives its work to a shared program in the background, which
 * goes on after End.
 */
export const limitOptions = [
  ...['-s', 'read-only', '-a', 'never'],
  ...['-c', `shell_environment_policy.set.${PASSWORD_VARIABLE}=none`],
];

/**
 * The start options that tell Codex where the tools are, for this session only.
 * They name the variable of the password and never the password. The third one
 * stops Codex from saving its environment in a file.
 * The last one approves the tool that suggests an edit, because a session that
 * may not ask refuses it otherwise. It is named alone, so that a tool that is
 * added later stays refused until somebody decides about it.
 * No value needs quotes, because Codex takes what is not TOML as text.
 */
export function toolOptions(url: string): string[] {
  return [
    `mcp_servers.rapidcmi5.url=${url}`,
    `mcp_servers.rapidcmi5.bearer_token_env_var=${PASSWORD_VARIABLE}`,
    'features.shell_snapshot=false',
    'mcp_servers.rapidcmi5.tools.rc5_update_current_slide.approval_mode=approve',
  ].flatMap((setting) => ['-c', setting]);
}

/** Starts Codex read-only, with the tools of the app when they are given. */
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
        { ...opts, args: [...limitOptions, ...toolOptions(tools.url)] },
        { env: tools.env, startFailure },
      )
    : startCommandSession(
        webContents,
        'codex',
        'codex',
        { ...opts, args: limitOptions },
        { startFailure },
      );
}

export {
  inputToSession,
  resizeSession,
  stopAllSessionsForWebContents,
  stopSession,
};
