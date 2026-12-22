import { useState, type ComponentType } from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import { Folder, Globe, Laptop, Moon, Sun } from 'lucide-react';
import { BrandMark, BrandWordmark } from './BrandArtwork';
import type {
  HostAppearance,
  OpenProject,
  ProjectDestination,
} from './hostOptions';
import { ProjectMenu, type ProjectMenuProps } from './ProjectMenu';
import { backupText } from './projectLocationText';
import { SavePopover, SaveStateButton, type SaveView } from './SaveState';
import {
  ellipsis,
  headerContainer,
  markSize,
  narrowHeader,
  phoneHeader,
  smallIconSize,
  srOnly,
  wordmarkHeight,
  type RegisterControl,
} from './shellLayout';
import { ShellTextButton } from './ShellTextButton';
import { ToolButton } from './ToolButton';

export const headerSx = {
  ...headerContainer,
  flex: 'none',
  color: 'var(--rc-text)',
  backgroundColor: 'var(--rc-panel)',
  borderBlockEnd: '1px solid var(--rc-seam)',
} as const;

export const headerRowSx = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--rc-gap)',
  paddingBlock: 'var(--rc-row)',
  paddingInline: 'var(--rc-row)',
  [narrowHeader]: {
    gap: 'calc(var(--rc-gap) / 2)',
    padding: 'var(--rc-gap)',
  },
  // The targets hold their own space, so a phone width goes to them.
  [phoneHeader]: {
    gap: 0,
    paddingInline: 'calc(var(--rc-gap) / 2)',
  },
} as const;

/** The full wordmark, or the mark alone where the header is narrow. */
export function BrandLogo() {
  return (
    <>
      <Box
        component="span"
        sx={{ display: 'inline-flex', [narrowHeader]: { display: 'none' } }}
      >
        <BrandWordmark height={wordmarkHeight} />
      </Box>
      <Box
        component="span"
        sx={{ display: 'none', [narrowHeader]: { display: 'inline-flex' } }}
      >
        <BrandMark size={markSize} />
      </Box>
    </>
  );
}

/** The toggle names what it does, and makes the choice an explicit one. */
export function ThemeToggle({ appearance }: { appearance: HostAppearance }) {
  const dark = appearance.resolvedMode === 'dark';
  return (
    <ToolButton
      label={dark ? 'Use light theme' : 'Use dark theme'}
      Icon={dark ? Sun : Moon}
      onClick={() => appearance.setPreference(dark ? 'light' : 'dark')}
    />
  );
}

const locationIcons: Record<
  ProjectDestination['kind'],
  ComponentType<{ size?: number | string }>
> = { browser: Globe, folder: Folder, desktop: Laptop };

/** Where the project lives. A project kept only in the browser stands out. */
function LocationChip({
  project,
  open,
  onOpen,
}: {
  project: OpenProject;
  open: boolean;
  onOpen: (anchor: HTMLElement) => void;
}) {
  const Icon = locationIcons[project.destination.kind];
  const inBrowser = project.destination.kind === 'browser';
  const lastCopy = inBrowser ? backupText(project) : undefined;
  const text = lastCopy
    ? `${project.chipText} · ${lastCopy}`
    : project.chipText;
  return (
    <ShellTextButton
      aria-haspopup="dialog"
      aria-expanded={open}
      title={text}
      onClick={(event) => onOpen(event.currentTarget)}
      sx={{
        flex: '0 1 auto',
        border: '1px solid',
        borderColor: inBrowser ? 'warning.main' : 'divider',
        color: inBrowser ? 'warning.main' : 'text.secondary',
        // The text leaves the screen but stays the name of the button.
        [narrowHeader]: {
          position: 'relative',
          flex: 'none',
          '& [data-part="text"]': srOnly,
        },
      }}
    >
      <Icon size={smallIconSize} />
      <Box component="span" data-part="text" sx={ellipsis}>
        {text}
      </Box>
    </ShellTextButton>
  );
}

export interface ProjectBarProps {
  project: OpenProject;
  /** Everything the project menu needs, without the ref that the bar sets. */
  menu: Omit<ProjectMenuProps, 'triggerRef' | 'projectName'>;
  /** Absent until the session reports a save state. */
  save?: SaveView;
  registerControl?: RegisterControl;
}

/** The save popover belongs to the open project, so its backup must too. */
export function backupOf(menu: ProjectBarProps['menu']) {
  return menu.backupAction?.projectId === menu.projectId
    ? menu.backupAction
    : undefined;
}

/** The header of the workspace, with the project, where it is saved and its save state. */
export function WorkspaceHeader({
  project,
  menu,
  save,
  appearance,
  registerControl,
}: ProjectBarProps & { appearance: HostAppearance }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Box component="header" sx={headerSx}>
      <Box sx={headerRowSx}>
        <ShellTextButton
          ref={(element) => registerControl?.('recent-projects', element)}
          aria-label="Recent projects"
          aria-busy={menu.pending === 'recent-projects' || undefined}
          aria-disabled={menu.pending === 'recent-projects' || undefined}
          title="Recent projects"
          onClick={() => {
            if (menu.pending !== 'recent-projects') menu.onRecentProjects();
          }}
          sx={{ flex: 'none', paddingInline: 0.5 }}
        >
          <BrandLogo />
        </ShellTextButton>
        <Divider
          orientation="vertical"
          flexItem
          sx={{
            borderColor: 'var(--rc-divider)',
            [narrowHeader]: { display: 'none' },
          }}
        />
        <ProjectMenu
          {...menu}
          projectName={project.name}
          triggerRef={(element) => registerControl?.('project-menu', element)}
        />
        <LocationChip
          project={project}
          open={anchor !== null}
          onOpen={setAnchor}
        />
        <Box sx={{ flex: 1 }} />
        {save && (
          <SaveStateButton
            buttonRef={(element) => registerControl?.('save', element)}
            status={save.status}
            open={anchor !== null}
            onOpen={setAnchor}
          />
        )}
        <ThemeToggle appearance={appearance} />
      </Box>
      <SavePopover
        anchor={anchor}
        onClose={() => setAnchor(null)}
        project={project}
        save={save}
        backupAction={backupOf(menu)}
      />
    </Box>
  );
}
