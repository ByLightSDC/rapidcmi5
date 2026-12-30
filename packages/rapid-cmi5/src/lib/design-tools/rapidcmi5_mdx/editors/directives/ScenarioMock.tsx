import { useState } from 'react';
import {
  Alert,
  Box,
  Stack,
  SxProps,
  Tabs,
  Tab,
  Typography,
} from '@mui/material';
import { Clock, ListChecks, Monitor, Server, Users } from 'lucide-react';
import { controlSizes, ToolButton } from '@rapid-cmi5/ui';
import { RC5ActivityTypeEnum, OuterStyle } from '@rapid-cmi5/cmi5-build-common';

function ScenarioMock({
  activity,
  scenarioName,
  innerSx,
  outerSx,
  outerStyle,
}: {
  activity: RC5ActivityTypeEnum;
  scenarioName?: string;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
}) {
  const [currentTab, setCurrentTab] = useState(0);

  const team = activity === RC5ActivityTypeEnum.consoles;
  const Icon = team ? Users : Server;
  return (
    <Box id="scenario-activity" sx={outerSx} {...outerStyle}>
      <Box
        sx={{
          ...innerSx,
          p: 0,
          borderRadius: 'var(--rc-panel-radius)',
          overflow: 'hidden',
          boxShadow: 'var(--rc-shadow)',
        }}
      >
        <Stack gap={1} bgcolor="var(--rc-tint)" px={{ xs: 2, sm: 3 }} py={2.5}>
          <Stack
            direction="row"
            alignItems="center"
            gap={1}
            color="var(--rc-link)"
          >
            <Icon size={controlSizes.smallIcon} />
            <Typography variant="body2">
              {team ? 'Team Exercise' : 'Scenario'}
            </Typography>
          </Stack>
          <Stack direction="row" alignItems="center" gap={1}>
            <Typography
              variant="h3"
              fontSize="var(--rc-prose-h2)"
              sx={{ overflowWrap: 'anywhere' }}
            >
              {scenarioName || 'Scenario Name'}
            </Typography>
            <ToolButton
              label="toggle-clock"
              hint="Toggles clock during a lesson"
              Icon={Clock}
              disabled
              keepFocusable
            />
          </Stack>
        </Stack>
        <Box px={{ xs: 2, sm: 3 }} py={2}>
          <Tabs
            className="lab-tabs"
            aria-label="Scenario Tabs"
            variant="scrollable"
            value={currentTab}
            onChange={(_, next: number) => setCurrentTab(next)}
          >
            <Tab
              icon={<Monitor size={controlSizes.smallIcon} />}
              iconPosition="start"
              label="Consoles"
            />
            <Tab
              icon={<ListChecks size={controlSizes.smallIcon} />}
              iconPosition="start"
              label="AutoGraders"
            />
          </Tabs>
          <Alert severity="info">
            {currentTab === 0
              ? 'During a lesson, consoles associated with this scenario can be accessed here'
              : 'During a lesson, autograder tasks appear here'}
          </Alert>
        </Box>
      </Box>
    </Box>
  );
}
export default ScenarioMock;
