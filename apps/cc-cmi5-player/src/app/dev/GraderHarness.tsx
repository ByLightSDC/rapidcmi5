import { createPortal } from 'react-dom';
import { createContext, useContext, useState } from 'react';
import {
  Button,
  Collapse,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from '@mui/material';

type HarnessActions = {
  graders: { uuid: string; name: string }[];
  emit: (uuid: string, success: boolean) => void;
  reset: () => void;
};
export const GraderHarnessContext = createContext<HarnessActions | null>(null);

export default function GraderHarness({
  drawerHost,
}: {
  drawerHost?: HTMLElement | null;
}) {
  const controls = useContext(GraderHarnessContext);
  const [expanded, setExpanded] = useState(false);
  const [choice, setSelected] = useState('');
  const [lastEvent, setLastEvent] = useState('');
  if (!controls?.graders.length) return null;
  const { graders } = controls;
  const grader = graders.find((row) => row.uuid === choice) ?? graders[0];
  const selected = grader.uuid;
  const emit = (success: boolean) => {
    controls.emit(selected, success);
    setLastEvent(grader.name + (success ? ' passed.' : ' emitted a failure.'));
  };
  const panel = (
    <Paper
      component="aside"
      aria-label="Test Harness"
      elevation={8}
      sx={{
        position: drawerHost ? 'relative' : 'fixed',
        alignSelf: 'flex-end',
        flexShrink: 0,
        right: drawerHost ? 0 : 16,
        bottom: drawerHost ? 0 : 16,
        zIndex: (theme) => theme.zIndex.drawer,
        width: expanded ? 320 : undefined,
        maxWidth: drawerHost ? '100%' : 'calc(100vw - 32px)',
        p: expanded ? 2 : 0.5,
      }}
    >
      <Button
        fullWidth
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls="grader-harness-controls"
      >
        Test Harness {expanded ? '−' : '+'}
      </Button>
      <Collapse in={expanded}>
        <Stack id="grader-harness-controls" spacing={1.5} sx={{ pt: 1 }}>
          <Select
            size="small"
            value={selected}
            inputProps={{ 'aria-label': 'Grader' }}
            onChange={(event) => setSelected(event.target.value)}
          >
            {graders.map((grader) => (
              <MenuItem key={grader.uuid} value={grader.uuid}>
                {grader.name}
              </MenuItem>
            ))}
          </Select>
          <Stack direction="row" spacing={1}>
            <Button variant="contained" onClick={() => emit(true)}>
              Emit pass
            </Button>
            <Button variant="outlined" onClick={() => emit(false)}>
              Emit fail
            </Button>
          </Stack>
          <Typography variant="caption" role="status">
            {lastEvent}
          </Typography>
          <Typography variant="caption">
            Successful results stay completed after later failures, matching
            live grading.
          </Typography>
          <Button
            onClick={() => {
              controls.reset();
              setLastEvent('Graders reset.');
            }}
          >
            Reset fixture
          </Button>
        </Stack>
      </Collapse>
    </Paper>
  );
  return drawerHost ? createPortal(panel, drawerHost) : panel;
}
