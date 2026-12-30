import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Fade, Paper } from '@mui/material';
import { TerminalSquare, X } from 'lucide-react';
import {
  PanelTitle,
  ToolbarButton,
  ToolButton,
  terminalLayout,
} from '@rapid-cmi5/ui';
import { StatusDot, TerminalView, readStoredBool } from './TerminalView';
import { isAlive, useKeptSession } from './useKeptSession';

const STORAGE_KEY_OPEN = 'terminalPanel.open';
interface TerminalPanelProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showFloatingButton?: boolean;
}

export default function TerminalPanel(props: TerminalPanelProps) {
  if (typeof window === 'undefined' || !window.terminalApi) return null;
  return <TerminalPanelInner {...props} />;
}

function TerminalPanelInner({
  open: controlledOpen,
  onOpenChange,
  showFloatingButton = true,
}: TerminalPanelProps) {
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(() =>
    readStoredBool(STORAGE_KEY_OPEN, false),
  );
  const open = controlledOpen ?? uncontrolledOpen;
  const { session, restart, report } = useKeptSession(open);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_OPEN, String(open));
    } catch {
      // storage unavailable
    }
  }, [open]);

  const setPanelOpen = useCallback(
    (nextOpen: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [isControlled, onOpenChange],
  );

  const handleOpen = useCallback(() => {
    setPanelOpen(true);
  }, [setPanelOpen]);

  return (
    <>
      <Fade in={showFloatingButton && !open} timeout={180} unmountOnExit>
        <Box
          sx={{
            position: 'fixed',
            bottom: terminalLayout.floatingOffset,
            right: 2,
            zIndex: 'drawer',
          }}
        >
          <ToolbarButton
            Icon={TerminalSquare}
            label="Open Terminal"
            variant="contained"
            onClick={handleOpen}
          />
        </Box>
      </Fade>
      <Paper
        square
        elevation={0}
        aria-hidden={!open}
        sx={{
          position: isControlled ? 'relative' : 'fixed',
          left: isControlled ? undefined : 0,
          right: isControlled ? undefined : 0,
          bottom: isControlled ? undefined : 0,
          width: '100%',
          height: isControlled ? '100%' : terminalLayout.floatingHeight,
          minWidth: 0,
          minHeight: 0,
          transform:
            isControlled || open ? 'translateY(0)' : 'translateY(100%)',
          display: 'flex',
          flexDirection: 'column',
          zIndex: isControlled ? undefined : 'modal',
        }}
      >
        <PanelTitle
          compact
          title="Terminal"
          actions={
            <>
              <StatusDot status={session?.status ?? 'starting'} />
              {session && !isAlive(session) && (
                <Button size="small" onClick={restart}>
                  Start again
                </Button>
              )}
            </>
          }
          hideButton={
            <ToolButton
              Icon={X}
              label="Hide terminal"
              onClick={() => setPanelOpen(false)}
            />
          }
        />
        <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
          {session && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: terminalLayout.background,
                padding: terminalLayout.outputInset,
              }}
            >
              <TerminalView
                key={session.run}
                api={window.terminalApi}
                visible={open}
                onStatusChange={report}
              />
            </div>
          )}
        </div>
      </Paper>
    </>
  );
}
