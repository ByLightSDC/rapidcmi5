import Box from '@mui/material/Box';
import { Settings } from 'lucide-react';
import type { HostOptions } from './hostOptions';
import { srOnly } from './shellLayout';
import { projectsLayout, ToolButton } from '@rapid-cmi5/ui';
import {
  BrandLogo,
  headerRowSx,
  headerSx,
  ThemeToggle,
} from './WorkspaceHeader';
import { availableTools } from './workspaceTools';

type StartHeaderProps = Pick<
  HostOptions,
  'appearance' | 'settings' | 'terminal' | 'ai' | 'developerTools' | 'chrome'
>;

/**
 * The header while no project is open. The host can hide it, as it hides the
 * header today, because the start screen itself needs no way out.
 */
export function StartHeader({ chrome, ...host }: StartHeaderProps) {
  if (!chrome.headerVisible) return null;
  return (
    <Box component="header" sx={headerSx}>
      <Box
        sx={{
          ...headerRowSx,
          boxSizing: 'border-box',
          ...projectsLayout.header,
        }}
      >
        <Box sx={{ position: 'relative', display: 'inline-flex' }}>
          <BrandLogo />
          <Box component="span" sx={srOnly}>
            RapidCMI5
          </Box>
        </Box>
        <Box sx={{ flex: 1 }} />
        {availableTools(['terminal', 'ai'], host).map(({ id, label, Icon }) => {
          const panel = id === 'ai' ? host.ai : host.terminal;
          return (
            <ToolButton
              key={id}
              label={
                id === 'ai' && host.ai.thinking ? `${label}, working` : label
              }
              badge={id === 'ai' && host.ai.thinking ? '…' : undefined}
              Icon={Icon}
              pressed={panel.open}
              onClick={panel.toggle}
            />
          );
        })}
        <ThemeToggle appearance={host.appearance} />
        <ToolButton
          label="Settings"
          Icon={Settings}
          onClick={() => host.settings.open()}
        />
      </Box>
    </Box>
  );
}
