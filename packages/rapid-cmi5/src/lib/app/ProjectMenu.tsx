import {
  useCallback,
  useId,
  useRef,
  useLayoutEffect,
  useState,
  type ComponentType,
  type ReactNode,
  type KeyboardEvent,
  type Ref,
} from 'react';
import ListSubheader from '@mui/material/ListSubheader';
import TextField from '@mui/material/TextField';
import type { useCourseMenu } from './useCourseMenu';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { menuLayout, productTokens } from '@rapid-cmi5/ui';
import {
  ArrowLeft,
  BookOpen,
  Plus,
  Pencil,
  RotateCw,
  ArrowRightLeft,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  Folder,
  House,
  Settings,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { BackupAction } from './hostOptions';
import {
  ellipsis,
  smallIconSize,
  srOnly,
  useTransitionDuration,
  type ControlId,
} from './shellLayout';
import { ShellTextButton } from './ShellTextButton';
import type { WorkspaceTool, WorkspaceToolId } from './workspaceTools';

/** What the menu can do with the open project. Each one leaves or changes it through the session. */
export interface ProjectActions {
  course?: ReturnType<typeof useCourseMenu>;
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
  course,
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

  const [switching, setSwitching] = useState(false);
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<HTMLElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const name = course?.title || projectName;
  const Icon = course?.title ? BookOpen : Folder;
  const retry = course?.retry;
  const count = course?.courses.length ?? 0;
  const blocked = readOnly ? 'This project is read-only' : course?.reason;
  const back = useCallback(() => {
    setSwitching(false);
    setQuery('');
  }, []);
  // The list of courses stays until the menu has faded out.
  const close = useCallback(() => setAnchor(null), []);
  const identity = JSON.stringify([
    projectId,
    course?.path,
    course?.retry,
    course?.reason,
    readOnly,
  ]);
  const previous = useRef(identity);
  const afterFile = async (run: () => void) => {
    if ((await course?.askFile()) && previous.current === identity) run();
  };
  useLayoutEffect(() => {
    if (previous.current !== identity) {
      previous.current = identity;
      close();
      setRenaming(null);
    }
  }, [close, identity]);
  const wasSwitching = useRef(false);
  useLayoutEffect(() => {
    if (open && list.current && switching !== wasSwitching.current) {
      const target = switching
        ? 'input, [role=menuitemradio]'
        : '[data-switch]';
      list.current.querySelector<HTMLElement>(target)?.focus();
      list.current.parentElement?.scrollTo?.(0, 0);
    }
    wasSwitching.current = switching;
  }, [switching, open]);

  // MenuList only traverses siblings. These rows also cross labelled groups.
  const enabled = '[role^="menuitem"]:not([aria-disabled="true"]), [data-back]';
  const navigate = (event: KeyboardEvent) => {
    if (
      event.target instanceof HTMLInputElement ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    )
      return;
    const rows = Array.from(
      list.current?.querySelectorAll<HTMLElement>(enabled) ?? [],
    );
    const current = rows.findIndex((row) => row === document.activeElement);
    const { key } = event;
    let next: HTMLElement | undefined;
    if (key === 'Home') next = rows[0];
    else if (key === 'End') next = rows.at(-1);
    else if (key === 'ArrowDown') next = rows[current + 1] ?? rows[0];
    else if (key === 'ArrowUp') next = rows[current - 1] ?? rows.at(-1);
    else if (key.length === 1 && key !== ' ') {
      next = [...rows.slice(current + 1), ...rows.slice(0, current + 1)].find(
        (row) =>
          row
            .getAttribute('aria-label')
            ?.toLowerCase()
            .startsWith(key.toLowerCase()),
      );
    } else return;
    event.preventDefault();
    event.stopPropagation();
    next?.focus();
  };

  const group = (key: string, label: string, children: ReactNode) => (
    <Box key={key} role="group" aria-labelledby={`${id}-${key}-label`}>
      <ListSubheader
        component="div"
        disableGutters
        disableSticky
        id={`${id}-${key}-label`}
        sx={{ ...menuLayout.searchLabel, overflowWrap: 'anywhere' }}
      >
        {label}
      </ListSubheader>
      {children}
    </Box>
  );
  const item = (
    key: string,
    text: string,
    Icon: ComponentType<{ size?: number | string }>,
    run: () => void,
    options: {
      disabled?: boolean;
      reason?: string;
      detail?: string;
      path?: string;
      next?: boolean;
      back?: boolean;
      checked?: boolean;
      destructive?: boolean;
    } = {},
  ): ReactNode => (
    <MenuItem
      component="div"
      data-back={options.back || undefined}
      key={options.path ? 'course:' + key : key}
      disabled={options.disabled || !!options.reason || pending === key}
      data-switch={options.next || undefined}
      data-testid={options.path ? 'course-' + options.path : undefined}
      aria-label={text}
      aria-describedby={
        options.reason || options.detail || options.next || options.path
          ? `${id}-${key}`
          : undefined
      }
      role={
        options.back
          ? 'button'
          : options.path
            ? 'menuitemradio'
            : options.checked === undefined
              ? undefined
              : 'menuitemcheckbox'
      }
      aria-checked={options.checked}
      onClick={() => {
        // The rows of a menu that fades out can still be under the pointer.
        if (!open) return;
        if (options.disabled || options.reason || pending === key) return;
        if (!options.next && !options.back) close();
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
          ...(options.reason && {
            '&.Mui-disabled': { opacity: 1, color: 'text.disabled' },
          }),
        },
      }}
    >
      <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0 }}>
        <Icon size={menuLayout.icon} />
      </Box>
      <Box
        component="span"
        sx={{ flex: 1, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
      >
        {text}
        {(options.detail || options.reason) && (
          <Box
            component="span"
            id={`${id}-${key}`}
            sx={{
              display: 'block',
              fontSize: menuLayout.detail,
              color: 'text.secondary',
            }}
          >
            {options.reason ?? options.detail}
          </Box>
        )}
      </Box>
      {options.path && !options.detail && (
        <span hidden id={`${id}-${key}`}>
          {options.path}
        </span>
      )}
      {options.next && (
        <span id={`${id}-switch`}>
          {count}
          <Box component="span" sx={srOnly}>
            {' '}
            courses
          </Box>
        </span>
      )}
      {options.checked && <Check size={smallIconSize} aria-hidden="true" />}
    </MenuItem>
  );

  const choices =
    switching && course
      ? course.courses.map(({ basePath, courseData, courseTitle }, index) => ({
          index,
          path: basePath,
          label: courseData?.courseTitle || courseTitle || basePath,
        }))
      : [];
  const titles = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of choices) {
    if (titles.has(label)) duplicates.add(label);
    titles.add(label);
  }
  const filter = query.trim().toLowerCase();
  const matches = choices.filter(
    ({ path, label }) =>
      label.toLowerCase().includes(filter) ||
      path.toLowerCase().includes(filter),
  );
  const backup =
    backupAction?.projectId === projectId ? backupAction : undefined;

  const rows = switching
    ? [
        item('back', 'Back', ArrowLeft, back, {
          back: true,
          detail: 'Switch course',
        }),
        count > 7 && (
          <Box key="search" role="presentation" sx={{ p: 1 }}>
            <TextField
              size="small"
              fullWidth
              placeholder="Search courses"
              inputProps={{ 'aria-label': 'Search courses' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || e.key === 'Tab') return;
                e.stopPropagation();
                if (['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
                  e.preventDefault();
                  const rows = list.current?.querySelectorAll<HTMLElement>(
                    '[role="menuitemradio"]',
                  );
                  const row = rows?.[e.key === 'ArrowUp' ? rows.length - 1 : 0];
                  if (e.key === 'Enter') row?.click();
                  else row?.focus();
                }
              }}
            />
          </Box>
        ),
        course && matches.length > 0 && (
          <Box key="choices" role="menu" aria-label="Switch course">
            {matches.map(({ path, label, index }) =>
              item(
                'course-' + index,
                label,
                BookOpen,
                () => course.select(path),
                {
                  path,
                  checked: path === course.path,
                  detail: duplicates.has(label) ? path : undefined,
                },
              ),
            )}
          </Box>
        ),
        !matches.length && (
          <Box key="none" role="status" sx={menuLayout.searchLabel}>
            No courses found
          </Box>
        ),
      ]
    : [
        tools.length > 0 &&
          group(
            'tools',
            'Go to',
            tools.map((tool) =>
              item(tool.id, tool.label, tool.Icon, () => onTool(tool.id), {
                checked: isPressed(tool.id),
                disabled,
              }),
            ),
          ),
        course &&
          group('course', 'Course', [
            course &&
              count > 1 &&
              item(
                'switch',
                'Switch course',
                ArrowRightLeft,
                () => setSwitching(true),
                { next: true },
              ),
            retry &&
              course &&
              item('retry', 'Retry', RotateCw, () => course.select(retry), {
                detail: retry,
                reason: course.reason,
              }),
            course?.path &&
              item(
                'rename',
                'Rename course',
                Pencil,
                () => afterFile(() => setRenaming(anchor)),
                {
                  reason: blocked,
                },
              ),
            course &&
              item('create', 'New course', Plus, course.create, {
                reason: blocked,
              }),
            course &&
              course.path &&
              item(
                'discard',
                'Discard unsaved changes',
                Undo2,
                course.discard,
                { reason: blocked ?? course.discardReason },
              ),
            course &&
              (course.path || (retry && count > 1)) &&
              item(
                'remove',
                'Delete course…',
                Trash2,
                () => afterFile(course.remove),
                {
                  destructive: true,
                  reason:
                    blocked ??
                    (count < 2
                      ? 'Create another course before deleting this one'
                      : undefined),
                },
              ),
          ]),
        group('project', `Project · ${projectName}`, [
          item('recent-projects', 'Recent projects', House, onRecentProjects),
          item(
            'project-settings',
            'Project settings',
            SlidersHorizontal,
            onProjectSettings,
            { disabled },
          ),
          backup &&
            item('download-backup', 'Download backup', Download, backup.run, {
              disabled: disabled || !backup.available,
            }),
          item('close-project', 'Close project', X, onCloseProject, {
            disabled,
          }),
          item('delete-project', 'Delete project…', Trash2, onDeleteProject, {
            disabled,
            reason: readOnly ? 'This project is read-only' : undefined,
            destructive: true,
          }),
        ]),
        tools.length > 0 && <Divider key="settings-divider" />,
        tools.length > 0 &&
          item('shortcuts', 'Keyboard shortcuts', CircleHelp, onShortcuts, {
            disabled,
          }),
        tools.length > 0 && item('settings', 'Settings', Settings, onSettings),
      ];
  return (
    <>
      <ShellTextButton
        ref={triggerRef}
        id={`${id}-trigger`}
        aria-label={`Course menu, ${name}`}
        aria-describedby={course?.path ? `${id}-folder` : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        title={name}
        onClick={(event) => {
          event.currentTarget.focus();
          back();
          setAnchor(event.currentTarget);
        }}
        sx={{
          // A long name and the chip beside it give way in proportion, so both stay readable.
          flex: '0 1 auto',
        }}
      >
        <Icon size={smallIconSize} aria-hidden="true" />
        <Box component="span" sx={ellipsis}>
          {name}
        </Box>
        <ChevronDown size={smallIconSize} aria-hidden="true" />
      </ShellTextButton>
      <span hidden id={`${id}-folder`} data-testid="course-folder">
        {course?.path}
      </span>
      {renaming &&
        course?.path &&
        course.rename(renaming, () => setRenaming(null))}
      <Menu
        id={`${id}-menu`}
        open={open}
        anchorEl={anchor}
        onClose={(_, reason) =>
          switching && reason === 'escapeKeyDown' ? back() : close()
        }
        variant="menu"
        autoFocus={false}
        transitionDuration={duration}
        slotProps={{
          paper: { sx: menuLayout.paper },
          transition: {
            onEntering: () =>
              list.current?.querySelector<HTMLElement>(enabled)?.focus(),
            onExited: back,
          },
          list: {
            ref: list,
            component: 'div',
            role: switching ? 'presentation' : 'menu',
            onKeyDownCapture: navigate,
            'aria-labelledby': switching ? undefined : `${id}-trigger`,
            sx: { padding: menuLayout.padding },
          },
        }}
      >
        {rows}
      </Menu>
    </>
  );
}
