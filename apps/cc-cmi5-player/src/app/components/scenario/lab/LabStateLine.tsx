import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import type { ButtonProps } from '@mui/material/Button';
import { Grip } from 'lucide-react';
import { LabIconButton, lowWindow } from './LabButton';
import { connectionText, type LabMachine } from './labTypes';

/** The time since the start as hours, minutes and seconds. */
function elapsed(startedAt: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

function SessionClock({ startedAt }: { startedAt: number }) {
  // Only the redraw is timed. The time itself is read from the device each time,
  // because a page in the background gets fewer ticks.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Box component="span" role="timer" title="Time in this session">
      {elapsed(startedAt)}
    </Box>
  );
}

interface LabStateLineProps {
  machine: LabMachine;
  /** The start of the session while the clock is shown. */
  clockFrom?: number;
  /** The handlers of the corner grip of a floating window. */
  grip?: Pick<
    ButtonProps,
    'onPointerDown' | 'onPointerMove' | 'onLostPointerCapture' | 'onKeyDown'
  >;
}

/** The line below the console: its state, the clock and the grip for the size. */
export function LabStateLine({ machine, clockFrom, grip }: LabStateLineProps) {
  const connected = machine.connection.kind === 'connected';
  return (
    <Box
      sx={{
        display: 'flex',
        flex: 'none',
        alignItems: 'center',
        gap: 1.5,
        minHeight: 34,
        paddingInlineStart: 1.75,
        borderTop: 1,
        borderColor: 'divider',
        backgroundColor: 'action.disabledBackground',
        color: 'text.secondary',
        typography: 'caption',
        fontVariantNumeric: 'tabular-nums',
        [lowWindow]: { minHeight: 26 },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          color: 'text.primary',
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            border: 2,
            borderColor: connected ? 'success.main' : 'warning.main',
            backgroundColor: connected ? 'success.main' : 'transparent',
          }}
        />
        <span role="status">{connectionText(machine.connection)}</span>
      </Box>
      {machine.protocol && <span>{machine.protocol}</span>}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          marginInlineStart: 'auto',
          paddingInlineEnd: grip ? 0 : 1.75,
        }}
      >
        {clockFrom !== undefined && <SessionClock startedAt={clockFrom} />}
        {grip && (
          <LabIconButton
            label="Resize console with arrow keys"
            Icon={Grip}
            {...grip}
            sx={{
              minHeight: 32,
              color: 'text.secondary',
              cursor: 'nwse-resize',
              touchAction: 'none',
              [lowWindow]: { minHeight: 26 },
            }}
          />
        )}
      </Box>
    </Box>
  );
}
