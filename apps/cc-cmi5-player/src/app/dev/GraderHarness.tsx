import { useDispatch, useSelector } from 'react-redux';
import { auJsonSel } from '../redux/auReducer';
import {
  setUnitResult,
  type UnitResult,
} from '../redux/progressNotificationReducer';
import { createPortal } from 'react-dom';
import { createContext, useContext, useState } from 'react';
import {
  Button,
  Collapse,
  Divider,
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

function ModuleCompletionPreview() {
  const dispatch = useDispatch();
  const au = useSelector(auJsonSel);

  function preview(outcome: UnitResult['outcome']) {
    const activities =
      outcome === 'passed'
        ? [
            {
              id: 'fixture-module-check',
              slideLabel: 'Slide 1',
              title: 'Sample knowledge check',
              scoreLabel: '90%',
            },
          ]
        : [];

    dispatch(
      setUnitResult({
        outcome,
        auTitle: au.title || au.auName || 'Fixture module',
        gradePercent: outcome === 'passed' ? 90 : undefined,
        scoredActivityCount: activities.length,
        activities,
      }),
    );
  }

  return (
    <>
      <Typography variant="subtitle2">Module completion</Typography>
      <Stack direction="row" spacing={1}>
        <Button variant="outlined" onClick={() => preview('completed')}>
          Preview complete
        </Button>
        <Button variant="outlined" onClick={() => preview('passed')}>
          Preview pass
        </Button>
      </Stack>
    </>
  );
}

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
        maxHeight: 'min(70vh, 480px)',
        overflowY: 'auto',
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
          <Divider />
          <ModuleCompletionPreview />
        </Stack>
      </Collapse>
    </Paper>
  );
  return drawerHost ? createPortal(panel, drawerHost) : panel;
}
