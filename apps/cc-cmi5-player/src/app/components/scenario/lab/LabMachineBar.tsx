import { controlSizes, learnerLayout } from '@rapid-cmi5/ui';
import Box from '@mui/material/Box';
import { Monitor, Server } from 'lucide-react';
import { LabTextButton, lowWindow, smallBar } from './LabButton';
import { connectionText, type LabMachine } from './labTypes';

interface LabMachineBarProps {
  machines: LabMachine[];
  activeId: string;
  onShowMachine: (id: string) => void;
}

/** Switches between the open machines. It also carries the name of a single one. */
export function LabMachineBar({
  machines,
  activeId,
  onShowMachine,
}: LabMachineBarProps) {
  return (
    <Box
      role="group"
      aria-label="Machines"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 0.5,
        // The third row is cut in half, which shows that a long list scrolls.
        maxHeight: 106,
        overflow: 'auto',
        paddingInline: 1.5,
        paddingBlock: 0.5,
        '@media (pointer: coarse)': { paddingBlock: 0.25 },
        borderTop: 1,
        borderColor: 'divider',
        backgroundColor: 'action.disabledBackground',
        [smallBar]: { paddingInline: 0.75 },
        [lowWindow]: { paddingBlock: 0.25, maxHeight: 58 },
      }}
    >
      {machines.map(({ id, name, kind, connection }) => {
        const Icon = kind === 'container' ? Server : Monitor;
        return (
          <LabTextButton
            key={id}
            aria-pressed={id === activeId}
            title={name}
            onClick={() => onShowMachine(id)}
            sx={{
              flex: '0 1 auto',
              fontSize: learnerLayout.detailText,
              maxWidth: '100%',
              paddingInline: 1.5,
              border: 1,
              borderColor: 'transparent',
              fontWeight: 500,
              color: 'text.secondary',
              '&[aria-pressed="true"]': {
                borderColor: 'divider',
                backgroundColor: 'background.paper',
                color: 'primary.main',
                fontWeight: 600,
              },
            }}
          >
            <Icon size={controlSizes.smallIcon} />
            <Box
              component="span"
              sx={{
                maxWidth: 200,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {name}
            </Box>
            {connection.kind !== 'connected' && (
              <Box
                component="span"
                sx={{
                  flex: 'none',
                  typography: 'caption',
                  color: 'text.secondary',
                }}
              >
                {connection.kind === 'lost'
                  ? 'Disconnected'
                  : connectionText(connection)}
              </Box>
            )}
          </LabTextButton>
        );
      })}
    </Box>
  );
}
