import {
  BookOpen,
  FolderOpen,
  GitBranch,
  ListChecks,
  SquareTerminal,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { HostOptions } from './hostOptions';
import { SparkleIcon } from './BrandArtwork';

/**
 * The tools that fill the side panel, and Changes, which has none and fills the
 * editing area. Only one of them shows at a time.
 */
export type PanelTool = 'outline' | 'files' | 'changes' | 'source-control';

/** AI Tools and the terminal have panels of their own, beside the side panel. */
export type WorkspaceToolId = PanelTool | 'ai' | 'terminal';

export interface WorkspaceTool {
  id: WorkspaceToolId;
  label: string;
  Icon: ComponentType<{ size?: number | string }>;
  /** Developer tools stand apart from the everyday ones. */
  developer: boolean;
}

const tools: Record<WorkspaceToolId, WorkspaceTool> = {
  outline: {
    id: 'outline',
    label: 'Course outline',
    Icon: BookOpen,
    developer: false,
  },
  files: {
    id: 'files',
    label: 'Project Files',
    Icon: FolderOpen,
    developer: false,
  },
  changes: {
    id: 'changes',
    label: 'Changes',
    Icon: ListChecks,
    developer: false,
  },
  ai: { id: 'ai', label: 'AI Tools', Icon: SparkleIcon, developer: false },
  'source-control': {
    id: 'source-control',
    label: 'Source Control',
    Icon: GitBranch,
    developer: true,
  },
  terminal: {
    id: 'terminal',
    label: 'Terminal',
    Icon: SquareTerminal,
    developer: true,
  },
};

export type ToolHost = Pick<HostOptions, 'developerTools' | 'terminal' | 'ai'>;

export function toolLabel(id: WorkspaceToolId) {
  return tools[id].label;
}

/** The one place that says what a host gets when it does not choose. */
export function hasDeveloperTools({
  developerTools = true,
}: Pick<HostOptions, 'developerTools'>) {
  return developerTools;
}

/**
 * The one availability rule that the rail, the project menu and the start
 * header share, so that a tool never shows in one of them and not in another.
 */
export function isToolAvailable(id: WorkspaceToolId, host: ToolHost) {
  switch (id) {
    case 'ai':
      return host.ai.available && host.ai.enabled;
    case 'source-control':
      return hasDeveloperTools(host);
    case 'terminal':
      return hasDeveloperTools(host) && host.terminal.available;
    default:
      return true;
  }
}

export function availableTools(order: WorkspaceToolId[], host: ToolHost) {
  return order.filter((id) => isToolAvailable(id, host)).map((id) => tools[id]);
}

export const railOrder: WorkspaceToolId[] = [
  'outline',
  'files',
  'changes',
  'ai',
  'source-control',
  'terminal',
];

export const menuOrder: WorkspaceToolId[] = [
  'outline',
  'files',
  'changes',
  'source-control',
  'terminal',
  'ai',
];
