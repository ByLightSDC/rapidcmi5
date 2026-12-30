import { learnerLayout } from '@rapid-cmi5/ui';
import Box from '@mui/material/Box';
import type { LabState, LabStateKind } from './labStates';

const dotColours: Record<LabStateKind, string> = {
  starting: 'info.main',
  busy: 'info.main',
  ready: 'success.main',
  stopping: 'info.main',
  stopped: 'text.secondary',
  ended: 'text.secondary',
  failed: 'error.main',
  broken: 'error.main',
  unknown: 'warning.main',
};

/** A state as a dot and a word. The dot is filled only for "Ready". */
export function LabStateWord({
  state: { kind, text },
  isRead = false,
  dotTestId,
}: {
  state: LabState;
  /** Has a screen reader read each change. */
  isRead?: boolean;
  /** Present while the state is another one than "Ready". */
  dotTestId?: string;
}) {
  const isReady = kind === 'ready';
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        typography: 'body2',
        fontSize: learnerLayout.detailText,
        fontWeight: 500,
        lineHeight: learnerLayout.lab.detailLeading,
        color: isReady ? dotColours[kind] : 'text.primary',
      }}
    >
      <Box
        component="span"
        aria-hidden="true"
        data-testid={isReady ? undefined : dotTestId}
        sx={{
          flex: 'none',
          boxSizing: 'border-box',
          width: learnerLayout.lab.dot,
          height: learnerLayout.lab.dot,
          borderRadius: '50%',
          border: 2,
          borderColor: dotColours[kind],
          backgroundColor: isReady ? dotColours[kind] : 'transparent',
        }}
      />
      <span role={isRead ? 'status' : undefined}>{text}</span>
    </Box>
  );
}
