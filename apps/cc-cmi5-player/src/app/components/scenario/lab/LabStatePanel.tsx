import { useId, type RefObject } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { Cloud } from 'lucide-react';
import { connectionText, type LabMachine } from './labTypes';

function panelText({ connection, name }: LabMachine) {
  switch (connection.kind) {
    case 'lost':
      return {
        heading: 'Console disconnected',
        text: 'Your progress is still here.',
      };
    case 'ended':
      return {
        heading: 'This lab has ended',
        text: 'Your progress is still here.',
      };
    default:
      return {
        heading: connectionText(connection),
        text:
          connection.kind === 'connecting' && connection.slow
            ? `${name} is taking longer than usual.`
            : `${name} opens here as soon as it answers.`,
      };
  }
}

interface LabStatePanelProps {
  machine: LabMachine;
  panel: RefObject<HTMLDivElement>;
  onReconnect: () => void;
}

/** Stands in for the console while there is none to use. */
export function LabStatePanel({
  machine,
  panel,
  onReconnect,
}: LabStatePanelProps) {
  const headingId = useId();
  const { connection } = machine;
  const { heading, text } = panelText(machine);
  const retry = connection.kind === 'lost' ? connection.retry : undefined;
  const reason = connection.kind === 'lost' ? connection.reason : undefined;
  const canReconnect =
    connection.kind === 'lost' ||
    (connection.kind === 'connecting' && connection.slow);

  return (
    <Box
      ref={panel}
      role="group"
      aria-labelledby={headingId}
      tabIndex={-1}
      sx={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        overflow: 'auto',
        paddingInline: 2.5,
        paddingBlock: 2,
        textAlign: 'center',
        backgroundColor: 'background.default',
        color: 'text.secondary',
        '&:focus-visible': {
          outline: 'var(--rc-focus-width) solid',
          outlineColor: 'primary.main',
          outlineOffset: -4,
        },
      }}
    >
      {/* Automatic margins centre the content and let a low window scroll to its top. */}
      <Box sx={{ margin: 'auto', maxWidth: 320 }}>
        <Box aria-hidden="true" sx={{ lineHeight: 0 }}>
          <Cloud size={36} />
        </Box>
        <Typography
          id={headingId}
          component="h3"
          variant="h6"
          sx={{ marginTop: 1.5, marginBottom: 0.5 }}
        >
          {heading}
        </Typography>
        <Typography variant="body2">{text}</Typography>
        {retry && (
          <Typography variant="body2" sx={{ marginTop: 0.5 }}>
            Trying again in {retry.seconds}{' '}
            {retry.seconds === 1 ? 'second' : 'seconds'}. Try {retry.attempt} of{' '}
            {retry.of}.
          </Typography>
        )}
        {reason && (
          <Typography
            variant="caption"
            component="p"
            sx={{ marginTop: 1, overflowWrap: 'anywhere' }}
          >
            {reason}
          </Typography>
        )}
        {canReconnect && (
          <Box sx={{ paddingTop: 2 }}>
            <Button
              type="button"
              variant="contained"
              onClick={() => {
                // The button goes away while the console connects. The panel stays.
                panel.current?.focus();
                onReconnect();
              }}
              sx={{ '@media (pointer: coarse)': { minHeight: 44 } }}
            >
              {retry ? 'Reconnect now' : 'Reconnect'}
            </Button>
          </Box>
        )}
      </Box>
    </Box>
  );
}
