import { Fragment, useRef, useState, type KeyboardEvent } from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import { CircleHelp, Settings } from 'lucide-react';
import { ToolButton, railLayout } from '@rapid-cmi5/ui';
import type { ControlId, RegisterControl } from './shellLayout';
import type { WorkspaceTool, WorkspaceToolId } from './workspaceTools';

/** What Source Control knows about the open project. */
export type GitIndicator =
  | { kind: 'connected'; unpushed: number }
  | { kind: 'no-remote' }
  | { kind: 'no-push-confirmed' }
  | { kind: 'unavailable' };

/** An unknown count is never shown as nothing to push. */
export function gitIndicator({
  isRepoConnectedToRemote,
  noPushConfirmed,
  unpushedCommits,
}: {
  /** Null while it is not known. */
  isRepoConnectedToRemote: boolean | null;
  noPushConfirmed: boolean;
  /** Null while it is not known. */
  unpushedCommits: number | null;
}): GitIndicator {
  if (isRepoConnectedToRemote === null) return { kind: 'unavailable' };
  if (!isRepoConnectedToRemote) return { kind: 'no-remote' };
  if (noPushConfirmed) return { kind: 'no-push-confirmed' };
  if (unpushedCommits === null) return { kind: 'unavailable' };
  return { kind: 'connected', unpushed: unpushedCommits };
}

interface RailProps {
  tools: WorkspaceTool[];
  isPressed: (id: WorkspaceToolId) => boolean;
  onTool: (id: WorkspaceToolId) => void;
  onSettings: () => void;
  onShortcuts: () => void;
  git: GitIndicator;
  /** What the tools of the assistant do while their panels are hidden. */
  assistant?: Partial<Record<WorkspaceToolId, 'working' | 'suggests'>>;
  /** The project is still opening, so no tool can be chosen. */
  disabled?: boolean;
  /** The control whose action is running. */
  pending?: ControlId;
  registerControl?: RegisterControl;
}

type RailItem = WorkspaceToolId | 'shortcuts' | 'settings';

const mostShown = 99;

function sourceControl(git: GitIndicator) {
  switch (git.kind) {
    case 'no-remote':
      return {
        label: 'Source Control, no remote',
        hint: 'Source Control. This project has no remote. Add one in Project settings.',
        badge: '!',
      };
    case 'no-push-confirmed':
      return {
        label: 'Source Control, no push confirmed yet',
        badge: '↑',
      };
    case 'unavailable':
      return {
        label: 'Source Control, status unavailable',
        hint: "Couldn't check Git status. Open Source Control to try again.",
        badge: '?',
      };
    case 'connected':
      if (git.unpushed <= 0) return { label: 'Source Control' };
      return {
        label: `Source Control, ${git.unpushed} ${git.unpushed === 1 ? 'commit' : 'commits'} not pushed`,
        badge: git.unpushed > mostShown ? `${mostShown}+` : git.unpushed,
      };
  }
}

/**
 * The icon rail of the workspace. It is one tab stop: the arrow keys, Home and
 * End move inside it, and Enter or Space uses the focused button.
 */
export function Rail({
  tools,
  isPressed,
  onTool,
  onSettings,
  onShortcuts,
  git,
  assistant = {},
  disabled = false,
  pending,
  registerControl,
}: RailProps) {
  const buttons = useRef(new Map<RailItem, HTMLButtonElement>());
  const [lastFocused, setLastFocused] = useState<RailItem>('outline');
  const items: RailItem[] = [
    ...tools.map((tool) => tool.id),
    'shortcuts',
    'settings',
  ];
  // A tool that has gone, such as one of the developer tools, leaves the tab stop to the first.
  const tabStop = items.includes(lastFocused) ? lastFocused : items[0];
  const firstDeveloperTool = tools.find((tool) => tool.developer)?.id;

  const moveFocus = (event: KeyboardEvent, from: RailItem) => {
    const index = items.indexOf(from);
    const last = items.length - 1;
    const target = {
      ArrowDown: index === last ? 0 : index + 1,
      ArrowUp: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    buttons.current.get(items[target])?.focus();
  };

  const itemProps = (id: RailItem) => ({
    ref: (element: HTMLButtonElement | null) => {
      if (element) buttons.current.set(id, element);
      else buttons.current.delete(id);
      if (id !== 'shortcuts') registerControl?.(id, element);
    },
    tabIndex: id === tabStop ? 0 : -1,
    onFocus: () => setLastFocused(id),
    onKeyDown: (event: KeyboardEvent) => moveFocus(event, id),
    tooltipPlacement: 'right' as const,
  });

  const details = (tool: WorkspaceTool) => {
    if (tool.id === 'source-control') return sourceControl(git);
    if (assistant[tool.id] === 'suggests') {
      return { label: `${tool.label}, 1 suggested edit`, badge: 1 };
    }
    if (assistant[tool.id] === 'working') {
      return { label: `${tool.label}, working`, badge: '…' };
    }
    return { label: tool.label };
  };

  return (
    <Box
      role="toolbar"
      aria-label="Workspace tools"
      aria-orientation="vertical"
      sx={{
        flex: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        ...railLayout,
      }}
    >
      {tools.map((tool) => (
        <Fragment key={tool.id}>
          {tool.id === firstDeveloperTool && (
            <Divider
              flexItem
              sx={{ borderColor: 'var(--rc-divider)', flex: 'none' }}
            />
          )}
          <ToolButton
            {...itemProps(tool.id)}
            {...details(tool)}
            Icon={tool.Icon}
            pressed={isPressed(tool.id)}
            disabled={disabled}
            keepFocusable
            busy={pending === tool.id}
            onClick={() => onTool(tool.id)}
          />
        </Fragment>
      ))}
      <Box sx={{ flex: 1 }} />
      <ToolButton
        {...itemProps('shortcuts')}
        label="Keyboard shortcuts"
        Icon={CircleHelp}
        onClick={onShortcuts}
      />
      <ToolButton
        {...itemProps('settings')}
        label="Settings"
        Icon={Settings}
        onClick={onSettings}
      />
    </Box>
  );
}
