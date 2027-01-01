import adapter from '@agentclientprotocol/codex-acp/package.json';
import fs from 'fs';
import path from 'path';
import { Readable, Writable } from 'stream';
import { CHAT_SERVER, chatTools } from './chatTools';
import type { Assistant, Connection, Link } from './connection';
import { instructions } from './instructions';
import { AssistantFailure, noAnswer, problemOf } from './problems';
import { otherToolServices, type Program } from './programs';

/** Where the program that starts Codex finds it. */
const PROGRAM_VARIABLE = 'RAPIDCMI5_CODEX';

/** What Codex can do by itself and does not get in the chat. */
const features = [
  'shell_tool',
  'unified_exec',
  'shell_snapshot',
  'view_image',
  'image_generation',
  'hooks',
  'plugins',
  'apps',
  'browser_use',
  'computer_use',
  'multi_agent',
  'goals',
  'memories',
  'tool_suggest',
  'sleep_tool',
  // These are off unless the author has turned them on.
  'multi_agent_v2',
  'agent_message_board',
  'agent_message_board_mcp',
  'code_mode',
  'code_mode_only',
  'context_management',
  'token_budget',
  'send_message_to_user_async',
  'standalone_web_search',
  'request_permissions_tool',
  'exec_permission_approvals',
  'host_skills_read',
  'executor_capability_discovery',
  'executor_capability_discovery_v2',
  'current_time_reminder',
];

/**
 * Codex is read-only and never asks. The tool that suggests an edit is approved
 * by its name, because a session that may not ask refuses it otherwise. The
 * tools, programs and instructions that the author has set up for Codex are
 * switched off, but not how the author signs in and reaches the model. Two
 * texts still reach the chat, because Codex has no setting that leaves them
 * out: the general AGENTS.md, and a text that the author has put in place of
 * the first instructions of Codex.
 */
const configOf = async (program: Program) => ({
  sandbox_mode: 'read-only',
  approval_policy: 'never',
  web_search: 'disabled',
  project_doc_max_bytes: 0,
  developer_instructions: '',
  compact_prompt: '',
  notify: [],
  skills: { include_instructions: false },
  features: Object.fromEntries(features.map((name) => [name, false])),
  mcp_servers: {
    ...Object.fromEntries(
      (await otherToolServices(program)).map((name) => [
        name,
        { enabled: false },
      ]),
    ),
    [CHAT_SERVER]: {
      enabled_tools: chatTools,
      tools: {
        rc5_update_current_slide: { approval_mode: 'approve' },
        rc5_propose_outline: { approval_mode: 'approve' },
        rc5_write_slide: { approval_mode: 'approve' },
      },
    },
  },
});

/**
 * Writes a program that starts Codex with what it reads only at its start,
 * because the adapter cannot pass that. The telemetry that the author has set
 * up could send the messages on, so there is none.
 */
async function startFile(folder: string): Promise<string> {
  const settings = [
    'otel.exporter=none',
    'otel.trace_exporter=none',
    'otel.metrics_exporter=none',
    'analytics.enabled=false',
    'features.multi_env_copy_file=false',
  ];
  const given = settings.map((setting) => `-c ${setting}`).join(' ');
  const isWindows = process.platform === 'win32';
  const file = path.join(folder, isWindows ? 'codex.cmd' : 'codex');
  const script = isWindows
    ? `@"%${PROGRAM_VARIABLE}%" ${given} %*\r\n`
    : `#!/bin/sh\nexec "$${PROGRAM_VARIABLE}" ${given} "$@"\n`;
  await fs.promises.writeFile(file, script, { mode: 0o700 });
  return file;
}

/** Connects Codex through its adapter, a program that speaks the Agent Client Protocol. */
async function connect(link: Link): Promise<Connection> {
  const { program, folder, adapters, tools, say, run } = link;
  const config = await configOf(program);
  const child = run(
    process.execPath,
    [path.join(adapters, 'codex-adapter.js')],
    {
      // The app itself runs the adapter, as Node would.
      ELECTRON_RUN_AS_NODE: '1',
      CODEX_PATH: await startFile(folder),
      [PROGRAM_VARIABLE]: program.path,
      CODEX_CONFIG: JSON.stringify(config),
    },
  );
  const { client, methods, ndJsonStream, PROTOCOL_VERSION } = await import(
    /* webpackMode: "eager" */ '@agentclientprotocol/sdk'
  );
  // The app offers no files and no terminal, so a request for one is refused.
  const { agent } = client({ name: 'RapidCMI5' })
    .onRequest(methods.client.session.requestPermission, ({ params }) => {
      const option = params.options.find(({ kind }) => kind === 'reject_once');
      return {
        outcome: option
          ? { outcome: 'selected', optionId: option.optionId }
          : { outcome: 'cancelled' },
      };
    })
    .onNotification(methods.client.session.update, ({ params: { update } }) => {
      if (update.sessionUpdate !== 'agent_message_chunk') return;
      if (update.content.type === 'text') say(update.content.text);
    })
    .connect(
      ndJsonStream(
        Writable.toWeb(child.stdin),
        // Node and the page have two types for the same stream.
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
      ),
    );

  /** Gives an error of the assistant its words. Without a code the connection itself failed. */
  const explain = (error: unknown): never => {
    if (error instanceof Error && 'code' in error)
      throw new AssistantFailure(problemOf(error, codex));
    throw error;
  };
  await agent.request(methods.agent.initialize, {
    protocolVersion: PROTOCOL_VERSION,
    clientCapabilities: {},
    clientInfo: { name: 'RapidCMI5', version: '1' },
  });
  const { sessionId } = await agent
    .request(methods.agent.session.new, {
      cwd: link.workFolder,
      systemPrompt: {
        mode: 'append',
        content: [{ type: 'text', text: instructions }],
      },
      _meta: { codex: { ephemeral: true } },
      mcpServers: [
        {
          type: 'http',
          name: CHAT_SERVER,
          url: tools.url,
          headers: [
            { name: 'Authorization', value: `Bearer ${tools.password}` },
          ],
        },
      ],
    })
    .catch(explain);

  return {
    ask: async (text) => {
      const { stopReason } = await agent
        .request(methods.agent.session.prompt, {
          sessionId,
          prompt: [{ type: 'text', text }],
        })
        .catch(explain);
      if (stopReason !== 'end_turn' && stopReason !== 'max_tokens')
        throw new AssistantFailure(noAnswer(codex));
    },
    stop: () => {
      agent
        .notify(methods.agent.session.cancel, { sessionId })
        .catch((error) => console.error('Codex could not be stopped:', error));
    },
  };
}

export const codex: Assistant = {
  id: 'codex',
  name: 'Codex',
  signIn:
    'Codex is not signed in on this computer. Open Codex, sign in there, and come back.',
  program: 'codex',
  minimum: adapter.minimumCodexVersion,
  connect,
};
