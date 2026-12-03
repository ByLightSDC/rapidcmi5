import GraderHarness from '../../dev/GraderHarness';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import ChecklistIcon from '@mui/icons-material/Checklist';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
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

export interface AutograderButtonProps {
  open: boolean;
  panelHost: HTMLDivElement | null;
  onOpen: () => void;
  onBack: () => void;
}

export default function AutograderButton({
  open,
  panelHost,
  onOpen,
  onBack,
}: AutograderButtonProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [harnessHost, setHarnessHost] = useState<HTMLDivElement | null>(null);
  const team = config.CMI5_SSO_ENABLED;
  const scenarios = useLessonScenarios(team ? 'consoles' : 'scenario');
  useEffect(() => {
    if (open) {
      if (!scenarios.length) onBack();
      else back.current?.focus({ preventScroll: true });
    }
  }, [open, panelHost, scenarios.length, onBack]);

  function returnToNavigation() {
    onBack();
    trigger.current?.focus({ preventScroll: true });
  }

  if (!scenarios.length) return null;

  return (
    <>
      <Button
        ref={trigger}
        aria-controls="autograder-panel"
        aria-expanded={open}
        aria-label="Autograders"
        onClick={open ? returnToNavigation : onOpen}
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
      {panelHost &&
        createPortal(
          <Stack
            component="section"
            id="autograder-panel"
            aria-labelledby="autograder-title"
            sx={{ height: '100%', minHeight: 0 }}
          >
            <Stack
              alignItems="flex-start"
              spacing={1}
              sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
            >
              <Button
                ref={back}
                size="small"
                startIcon={<ArrowBackIcon />}
                onClick={returnToNavigation}
                sx={{ textTransform: 'none' }}
              >
                Back to navigation
              </Button>
              <Typography
                component="h2"
                variant="h5"
                id="autograder-title"
                fontWeight={600}
              >
                Autograders
              </Typography>
            </Stack>
            <Stack spacing={4} sx={{ p: 2, overflowY: 'auto' }}>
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
            <div
              ref={setHarnessHost}
              style={{ alignSelf: 'flex-end', maxWidth: '100%' }}
            />
          </Stack>,
          panelHost,
        )}
    </>
  );
}
