import { useContext, useState } from 'react';
import { Alert, Box, Button, Drawer, Stack, Typography } from '@mui/material';
import { BookOpen, ListChecks, X } from 'lucide-react';
import { AuManagerContext } from '../../session/AuManager';
import { LabTasksContext } from '../scenario/lab/LabDock';
import { useLessonScenarios } from '../scenario/useLessonScenarios';
import {
  config,
  PanelTitle,
  ToolButton,
  ToolbarButton,
  learnerLayout,
} from '@rapid-cmi5/ui';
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

export default function AutograderButton({
  onSelect,
}: {
  onSelect: (index: number) => void;
}) {
  const { activeTab } = useContext(AuManagerContext);
  const tasksOf = useContext(LabTasksContext);
  const [open, setOpen] = useState(false);
  const team = config.CMI5_SSO_ENABLED;
  const scenarios = useLessonScenarios(team ? 'consoles' : 'scenario');
  if (!scenarios.length) return null;
  const tasks =
    scenarios.length === 1 ? tasksOf(scenarios[0].content) : undefined;
  const count = tasks ? `${tasks.done}/${tasks.total}` : undefined;

  return (
    <>
      <ToolbarButton
        label="Autograders"
        Icon={ListChecks}
        emphasized
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-description={
          tasks ? `${tasks.done} of ${tasks.total} complete` : undefined
        }
        onClick={() => setOpen(true)}
      >
        <Box
          component="span"
          sx={{
            display: { xs: 'none', sm: 'inline' },
            [learnerLayout.phone.query]: { display: 'none' },
          }}
        >
          Autograders
        </Box>
        {count && (
          <Box
            component="span"
            sx={{
              px: 0.75,
              borderRadius: 'var(--rc-control-radius)',
              bgcolor: 'var(--rc-tint)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {count}
          </Box>
        )}
      </ToolbarButton>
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
            sx: { width: learnerLayout.drawerWidth },
          },
        }}
      >
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <PanelTitle
            id="autograder-title"
            title="Autograders"
            hideButton={
              <ToolButton
                label="Close autograders"
                Icon={X}
                onClick={() => setOpen(false)}
              />
            }
          />
        </Box>
        <Stack spacing={4} sx={{ p: 3, overflowY: 'auto' }}>
          {(team ? scenarios : scenarios.slice(0, 1)).map(
            ({ content, slideIndices }) => (
              <Box key={content.uuid || content.name}>
                <Typography variant="caption" color="var(--rc-link)">
                  {team ? 'Team exercise' : 'RangeOS scenario'}
                </Typography>
                <Typography
                  component="h3"
                  variant="h5"
                  sx={{ mb: 2, overflowWrap: 'anywhere' }}
                >
                  {content.name}
                </Typography>
                {team ? (
                  <TeamGraderPanel content={content} />
                ) : (
                  <IndividualPanel />
                )}
                {!slideIndices.includes(activeTab) && (
                  <ToolbarButton
                    Icon={BookOpen}
                    label={`Go to slide ${slideIndices[0] + 1}`}
                    emphasized
                    onClick={() => {
                      setOpen(false);
                      onSelect(slideIndices[0]);
                    }}
                  />
                )}
              </Box>
            ),
          )}
        </Stack>
      </Drawer>
    </>
  );
}
