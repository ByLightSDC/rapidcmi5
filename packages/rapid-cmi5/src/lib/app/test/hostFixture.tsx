import { useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import { useTheme } from '@mui/material/styles';
import type { ProductMode, ProductPreference } from '@rapid-cmi5/ui';
import type { HostOptions, OpenProject } from '../hostOptions';
import { WorkspaceFrame, type WorkspaceFrameProps } from '../WorkspaceFrame';
import type { PanelTool } from '../workspaceTools';

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

export const longName =
  'Network foundations for new analysts in the northern region, spring intake';

export const projects = {
  browser: {
    name: 'Network foundations',
    destination: { kind: 'browser' },
    chipText: 'Kept only in this browser',
    sentence:
      'Kept only in this browser. Clearing site data deletes it. Download a backup to keep a copy.',
    saving: 'automatic',
    lastBackup: { at: daysAgo(3), how: 'requested' },
  },
  folder: {
    name: 'Network foundations',
    destination: { kind: 'folder', folderName: 'network' },
    chipText: 'Folder · network',
    sentence:
      'Saved to the folder you chose. The browser asks for permission again in a new session.',
    saving: 'on-save',
  },
  desktop: {
    name: 'Network foundations',
    destination: {
      kind: 'desktop',
      folderName: 'network',
      fullPath: '/home/author/RapidCMI5/localFileSystem/network',
    },
    chipText: 'On this computer · network',
    sentence: 'Saved in your RapidCMI5 folder as network.',
    saving: 'on-save',
  },
} satisfies Record<string, OpenProject>;

const noop = () => undefined;

/** A host with working toggles, which stands in for the frontend. */
export function useFixtureHost({
  desktop,
  developerTools,
  aiEnabled = true,
  aiThinking = false,
  aiHasEdit = false,
  headerVisible = true,
}: {
  desktop: boolean;
  developerTools?: boolean;
  aiEnabled?: boolean;
  aiThinking?: boolean;
  aiHasEdit?: boolean;
  headerVisible?: boolean;
}): HostOptions {
  const mode: ProductMode = useTheme().palette.mode;
  const [preference, setPreference] = useState<ProductPreference>('system');
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  return {
    developerTools,
    chrome: { headerVisible, breadcrumbsVisible: headerVisible },
    appearance: { preference, resolvedMode: mode, setPreference },
    settings: { open: noop },
    terminal: {
      available: desktop,
      open: terminalOpen,
      toggle: () => setTerminalOpen((open) => !open),
      hide: () => setTerminalOpen(false),
    },
    ai: {
      available: desktop,
      enabled: aiEnabled,
      open: aiOpen,
      thinking: aiThinking,
      hasSuggestedEdit: aiHasEdit,
      toggle: () => setAiOpen((open) => !open),
      hide: () => setAiOpen(false),
    },
    onProjectChange: noop,
  };
}

/** The frame with a session that accepts every move at once. */
export function FixtureFrame({
  host,
  initialTool = 'outline',
  panel,
  children,
  ...props
}: Partial<WorkspaceFrameProps> & {
  host: WorkspaceFrameProps['host'];
  initialTool?: PanelTool;
  children?: ReactNode;
}) {
  const [activeTool, setActiveTool] = useState<PanelTool>(initialTool);
  const [panelOpen, setPanelOpen] = useState(true);
  return (
    <WorkspaceFrame
      host={host}
      projectId="project-1"
      project={projects.folder}
      backupAction={null}
      closeProject={async () => ({ closed: true })}
      closeRisk={() => ({ safe: true })}
      actions={{
        onRecentProjects: noop,
        onProjectSettings: noop,
        onCloseProject: noop,
        onDeleteProject: noop,
      }}
      git={{ kind: 'connected', unpushed: 3 }}
      activeTool={activeTool}
      panelOpen={panelOpen}
      onShowTool={(tool) => {
        setActiveTool(tool);
        setPanelOpen(true);
      }}
      onHidePanel={() => setPanelOpen(false)}
      panel={
        panel ?? (
          <Box sx={{ padding: 'var(--rc-row)' }}>
            <button type="button">First item of {activeTool}</button>
          </Box>
        )
      }
      {...props}
    >
      {children ?? (
        <Box sx={{ padding: 'var(--rc-page-pad)' }}>
          <h2>The journey of a packet</h2>
          <p>A single click can send data across dozens of networks.</p>
          <button type="button">A control in the editor</button>
        </Box>
      )}
    </WorkspaceFrame>
  );
}
