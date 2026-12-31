import { useState } from 'react';
import Box from '@mui/material/Box';
import { ArrowLeft } from 'lucide-react';
import { ProjectMenu } from './ProjectMenu';
import { SavePopover, SaveStateButton } from './SaveState';
import {
  phoneHeader,
  smallIconSize,
  srOnly,
  type RegisterControl,
} from './shellLayout';
import { ShellTextButton } from './ShellTextButton';
import {
  backupOf,
  headerRowSx,
  headerSx,
  type ProjectBarProps,
} from './WorkspaceHeader';

/**
 * Stands in for the header when the host hides it, so that an embedded editor
 * keeps a way out, the course menu and the save state.
 */
export function CompactBar({
  project,
  menu,
  save,
  registerControl,
  actionRef,
  exportAction,
}: ProjectBarProps & { registerControl?: RegisterControl }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const leaving = menu.pending === 'recent-projects';
  return (
    <Box component="header" sx={headerSx}>
      <Box sx={{ ...headerRowSx, paddingBlock: 'calc(var(--rc-gap) / 2)' }}>
        <ShellTextButton
          ref={(element) => registerControl?.('recent-projects', element)}
          aria-busy={leaving || undefined}
          aria-disabled={leaving || undefined}
          title="Recent projects"
          onClick={() => {
            if (!leaving) menu.onRecentProjects();
          }}
          sx={{ flex: 'none' }}
        >
          <ArrowLeft size={smallIconSize} aria-hidden="true" />
          <Box component="span" sx={{ [phoneHeader]: srOnly }}>
            Recent projects
          </Box>
        </ShellTextButton>
        <ProjectMenu
          {...menu}
          projectName={project.name}
          triggerRef={(element) => registerControl?.('project-menu', element)}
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
        <Box ref={actionRef} sx={{ display: 'contents' }} />
        {exportAction}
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
