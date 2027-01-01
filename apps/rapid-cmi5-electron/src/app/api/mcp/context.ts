import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { BrowserWindow } from 'electron';
import type { registerLessonTools } from './tools/lesson';
import type { ToolName } from './tools';

/** Which tools an assistant gets, and what goes along with their use. */
export interface ToolPolicy {
  tools: readonly ToolName[];
  lesson?: Parameters<typeof registerLessonTools>[1];
  /** Runs a tool, or answers in its place. */
  use: (
    tool: ToolName,
    run: () => Promise<CallToolResult>,
  ) => Promise<CallToolResult>;
}

export interface McpContext {
  rootDir: string;
  getMainWindow: () => BrowserWindow | null;
  /** Without it an assistant gets every tool. */
  policy?: ToolPolicy;
}
