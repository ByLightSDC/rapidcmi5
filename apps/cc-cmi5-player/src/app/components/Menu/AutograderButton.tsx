import GraderHarness from '../../dev/GraderHarness';
import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Drawer,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import ChecklistIcon from '@mui/icons-material/Checklist';
import CloseIcon from '@mui/icons-material/Close';
import { useLessonScenarios } from '../scenario/useLessonScenarios';
import { config } from '@rapid-cmi5/ui';
import { useSelector } from 'react-redux';
import {
  rangeDataErrorSel,
  rangeConsoleDataErrorSel,
  scenarioAccessIssueSel,
} from '../../redux/auReducer';
import { useIndividualGraders } from '../scenario/IndividualGraders';
import ScenarioProgress from '../scenario/ScenarioProgress';
import ScenarioAccessAlert from '../scenario/ScenarioAccessAlert';
import TeamGraderPanel from '../team-consoles/TeamGraderPanel';

function IndividualPanel() {
  const {
    agsLoaded,
    agsError,
    retryAutoGraders,
    finishedTaskUUIDs,
    failedTaskUUIDs,
    autoGraders,
    labProgress,
  } = useIndividualGraders();
  const issue = useSelector(scenarioAccessIssueSel);
  const rangeError = useSelector(rangeDataErrorSel);
  const consoleError = useSelector(rangeConsoleDataErrorSel);
  if (issue) return <ScenarioAccessAlert issue={issue} />;
  if ((rangeError || consoleError) && !autoGraders.length)
    return <Alert severity="error">{rangeError || consoleError}</Alert>;
  return (
    <>
      {agsError && (
        <Alert
          severity="error"
          action={<Button onClick={retryAutoGraders}>Try again</Button>}
        >
          {agsError}
        </Alert>
      )}
      {autoGraders.length ? (
        <ScenarioProgress
          autoGraders={autoGraders}
          failedTasks={failedTaskUUIDs}
          finishedTasks={finishedTaskUUIDs}
          labProgress={labProgress}
        />
      ) : agsLoaded ? (
        <Typography>No autograders are configured for this lab.</Typography>
      ) : (
        !agsError && (
          <Typography role="status">Waiting for lab autograders…</Typography>
        )
      )}
    </>
  );
}

export default function AutograderButton() {
  const [open, setOpen] = useState(false);
  const [harnessHost, setHarnessHost] = useState<HTMLDivElement | null>(null);
  const team = config.CMI5_SSO_ENABLED;
  const scenarios = useLessonScenarios(team ? 'consoles' : 'scenario');
  if (!scenarios.length) return null;

  return (
    <>
      <Button
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Autograders"
        onClick={() => setOpen(true)}
        size="small"
        sx={{
          minWidth: 36,
          mx: 0.5,
          gap: 0.75,
          textTransform: 'none',
          color: 'text.primary',
          fontWeight: 600,
        }}
      >
        <ChecklistIcon fontSize="small" />
        <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
          Autograders
        </Box>
      </Button>
      <GraderHarness drawerHost={open ? harnessHost : null} />
      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        ModalProps={{ keepMounted: true }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-modal': true,
            'aria-labelledby': 'autograder-title',
            sx: { width: 'min(100%, 420px)' },
          },
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ px: 3, py: 2, borderBottom: 1, borderColor: 'divider' }}
        >
          <Typography
            component="h2"
            variant="h5"
            id="autograder-title"
            fontWeight={600}
          >
            Autograders
          </Typography>
          <IconButton
            aria-label="Close autograders"
            onClick={() => setOpen(false)}
          >
            <CloseIcon />
          </IconButton>
        </Stack>
        <Stack spacing={4} sx={{ p: 3, overflowY: 'auto' }}>
          {(team ? scenarios : scenarios.slice(0, 1)).map((content) => (
            <Box key={content.uuid || content.name}>
              <Typography
                component="h3"
                variant="subtitle2"
                color="text.secondary"
                sx={{ mb: 2, overflowWrap: 'anywhere' }}
              >
                {content.name}
              </Typography>
              {team ? (
                <TeamGraderPanel content={content} />
              ) : (
                <IndividualPanel />
              )}
            </Box>
          ))}
        </Stack>
        <div ref={setHarnessHost} style={{ alignSelf: 'flex-end' }} />
      </Drawer>
    </>
  );
}
