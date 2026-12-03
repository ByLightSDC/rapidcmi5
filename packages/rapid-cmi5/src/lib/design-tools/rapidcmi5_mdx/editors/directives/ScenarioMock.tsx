import { useMemo } from 'react';

/* MUI */
import {
  Alert,
  Box,
  Divider,
  IconButton,
  Stack,
  SxProps,
  Tooltip,
  Typography,
} from '@mui/material';

/* Icons*/
import AccessTimeIcon from '@mui/icons-material/AccessTime';

import { OverflowTypography } from '@rapid-cmi5/ui';

import { RC5ActivityTypeEnum, OuterStyle } from '@rapid-cmi5/cmi5-build-common';

/**
 * Mock Activity display so course authors can perceive activity layout in preview mode
 * @returns JSX.Element
 */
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
  const scenarioStatus = useMemo(() => {
    return (
      <Stack
        direction="row"
        sx={{
          display: 'flex',
          alignItems: 'center',
          alignContent: 'center',
        }}
      >
        <OverflowTypography
          uuid="Scenario UUID"
          title={scenarioName || 'Scenario Name'}
          variant="h5"
          sxProps={{
            fontWeight: 'bold',
          }}
        />
      </Stack>
    );
  }, []);

  return (
    <Box
      id="scenario-activity"
      className="paper-activity"
      sx={{
        //REF Background backgroundColor: 'background.default',
        ...outerSx,
      }}
      {...outerStyle}
    >
      <Stack sx={{ padding: 2, ...innerSx }}>
        <Typography variant="caption">{activity}</Typography>
        <Stack
          direction="row"
          sx={{
            padding: 0,
            position: 'relative',
          }}
        >
          {scenarioStatus}
          <Stack
            direction="row"
            sx={{
              display: 'flex',
              alignItems: 'center',
              minWidth: '132px',
            }}
          >
            <IconButton aria-label="toggle-clock">
              <Tooltip
                arrow
                enterDelay={500}
                enterNextDelay={500}
                title="Toggles clock during a lesson"
                placement="bottom"
              >
                <AccessTimeIcon />
              </Tooltip>
            </IconButton>
          </Stack>
          <Typography
            color="text.primary"
            variant="subtitle2"
            sx={{ ml: 'auto', alignSelf: 'center' }}
          >
            Consoles
          </Typography>
        </Stack>
        <Divider />
        <Box sx={{ margin: '12px' }}>
          <Alert
            severity="info"
            sx={{
              backgroundColor: 'transparent',
              borderColor: 'transparent',
              padding: '12px',
              maxWidth: '640px',
            }}
          >
            During a lesson, consoles associated with this scenario can be
            accessed here
          </Alert>
        </Box>
      </Stack>
    </Box>
  );
}

export default ScenarioMock;
