import { learnerLayout } from '@rapid-cmi5/ui';
import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import { consoleType } from './ConsoleLabel';
import { lowWindow } from './LabButton';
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

export function ConnectionDot({ connected }: { connected: boolean }) {
  return (
    <Box
      component="span"
      aria-hidden="true"
      data-testid={connected ? 'console-connected' : undefined}
      sx={{
        flex: 'none',
        boxSizing: 'border-box',
        width: learnerLayout.lab.dot,
        height: learnerLayout.lab.dot,
        borderRadius: '50%',
        border: 2,
        borderColor: connected ? 'success.main' : 'warning.main',
        backgroundColor: connected ? 'success.main' : 'transparent',
      }}
    />
  );
}

interface LabStateLineProps {
  machine: LabMachine;
  /** The start of the session while the clock is shown. */
  clockFrom?: number;
  /** Leaves the corner free for the grip of a floating window. */
  grip: boolean;
}

/** The line below the console: its state and the clock. */
export function LabStateLine({ machine, clockFrom, grip }: LabStateLineProps) {
  const connected = machine.connection.kind === 'connected';
  return (
    <Box
      sx={{
        display: 'flex',
        flex: 'none',
        alignItems: 'center',
        gap: 1.5,
        minHeight: learnerLayout.lab.statusHeight,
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
        <ConnectionDot connected={connected} />
        <span role="status">{connectionText(machine.connection)}</span>
      </Box>
      {machine.protocol && <span>{consoleType(machine.protocol)}</span>}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          marginInlineStart: 'auto',
          paddingInlineEnd: grip ? 5.5 : 1.75,
        }}
      >
        {clockFrom !== undefined && <SessionClock startedAt={clockFrom} />}
      </Box>
    </Box>
  );
}
