import {
  useId,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { menuLayout, productTokens } from '@rapid-cmi5/ui';
import {
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  Folder,
  House,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { BackupAction } from './hostOptions';
import {
  ellipsis,
  narrowHeader,
  smallIconSize,
  useTransitionDuration,
  type ControlId,
} from './shellLayout';
import { ShellTextButton } from './ShellTextButton';
import type { WorkspaceTool, WorkspaceToolId } from './workspaceTools';

/** What the menu can do with the open project. Each one leaves or changes it through the session. */
export interface ProjectActions {
  onRecentProjects: () => void;
  onProjectSettings: () => void;
  onCloseProject: () => void;
  onDeleteProject: () => void;
}

export interface ProjectMenuProps extends ProjectActions {
  projectId: string;
  projectName: string;
  tools: WorkspaceTool[];
  isPressed: (id: WorkspaceToolId) => boolean;
  onTool: (id: WorkspaceToolId) => void;
  onSettings: () => void;
  onShortcuts: () => void;
  /** Hidden while it is null or belongs to another project. */
  backupAction: BackupAction | null;
  /** The project is still opening, so only leaving it and Settings can be chosen. */
  disabled?: boolean;
  /** Another tab holds the project, so it cannot be deleted from here. */
  readOnly?: boolean;
  /** The control whose action is running. */
  pending?: ControlId;
  triggerRef?: Ref<HTMLButtonElement>;
}

/** The menu of the open project, which also holds every tool of the rail. */
export function ProjectMenu({
  projectId,
  projectName,
  tools,
  isPressed,
  onTool,
  onRecentProjects,
  onProjectSettings,
  onCloseProject,
  onDeleteProject,
  onSettings,
  onShortcuts,
  backupAction,
  disabled = false,
  readOnly = false,
  pending,
  triggerRef,
}: ProjectMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  const duration = useTransitionDuration();
  const open = anchor !== null;

  const item = (
    key: string,
    text: string,
    Icon: ComponentType<{ size?: number | string }>,
    run: () => void,
    options: {
      disabled?: boolean;
      checked?: boolean;
      destructive?: boolean;
    } = {},
  ): ReactNode => (
    <MenuItem
      key={key}
      disableRipple
      disabled={options.disabled || pending === key}
      role={options.checked === undefined ? undefined : 'menuitemcheckbox'}
      aria-checked={options.checked}
      onClick={() => {
        setAnchor(null);
        run();
      }}
      sx={{
        // The class outranks the sizes that the library sets for wide windows.
        '&&': {
          minHeight: productTokens.minHeight.control,
          '@media (pointer: coarse)': {
            minHeight: productTokens.minHeight.touch,
          },
          gap: 1,
          paddingInline: 'var(--rc-row)',
          borderRadius: 'var(--rc-control-radius)',
          fontSize: menuLayout.text,
          fontWeight: menuLayout.weight,
          color: options.destructive ? 'error.main' : 'text.primary',
        },
      }}
    >
      <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0 }}>
        <Icon size={menuLayout.icon} />
      </Box>
      <Box component="span" sx={{ flex: 1 }}>
        {text}
      </Box>
      {options.checked && <Check size={smallIconSize} aria-hidden="true" />}
    </MenuItem>
  );

  const backup =
    backupAction?.projectId === projectId ? backupAction : undefined;

  return (
    <>
      <ShellTextButton
        ref={triggerRef}
        id={`${id}-trigger`}
        aria-label={`Project menu, ${projectName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        title={projectName}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{
          // A long name and the chip beside it give way in proportion, so both stay readable.
          flex: '0 1 auto',
          [narrowHeader]: { '& [data-part="folder"]': { display: 'none' } },
        }}
      >
        <Folder size={smallIconSize} data-part="folder" aria-hidden="true" />
        <Box component="span" sx={ellipsis}>
          {projectName}
        </Box>
        <ChevronDown size={smallIconSize} aria-hidden="true" />
      </ShellTextButton>
      <Menu
        id={`${id}-menu`}
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        transitionDuration={duration}
        slotProps={{
          paper: { sx: menuLayout.paper },
          list: {
            'aria-labelledby': `${id}-trigger`,
            sx: { padding: menuLayout.padding },
          },
        }}
      >
        {item('recent-projects', 'Recent projects', House, onRecentProjects)}
        <Divider />
        {tools.map((tool) =>
          item(tool.id, tool.label, tool.Icon, () => onTool(tool.id), {
            checked: isPressed(tool.id),
            disabled,
          }),
        )}
        <Divider />
        {item(
          'project-settings',
          'Project settings',
          SlidersHorizontal,
          onProjectSettings,
          { disabled },
        )}
        {backup &&
          item('download-backup', 'Download backup', Download, backup.run, {
            disabled: disabled || !backup.available,
          })}
        {item('close-project', 'Close project', X, onCloseProject, {
          disabled,
        })}
        {item('delete-project', 'Delete project…', Trash2, onDeleteProject, {
          disabled: disabled || readOnly,
          destructive: true,
        })}
        <Divider />
        {item('shortcuts', 'Keyboard shortcuts', CircleHelp, onShortcuts, {
          disabled,
        })}
        {item('settings', 'Settings', Settings, onSettings)}
      </Menu>
    </>
  );
}
