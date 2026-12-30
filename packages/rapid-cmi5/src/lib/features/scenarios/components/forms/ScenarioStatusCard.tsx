import {
  Box,
  Chip,
  CircularProgress,
  Divider,
  Stack,
  Typography,
} from '@mui/material';
import { CircleCheck, TriangleAlert, Info, FolderOpen } from 'lucide-react';
import { controlSizes, useRangeApi } from '@rapid-cmi5/ui';

interface ScenarioCardProps {
  scenarioUUID?: string;
  scenarioName?: string;
}

type ValidationState = 'loading' | 'valid' | 'not-found' | 'not-connected';

const states = {
  loading: { label: 'Checking…', color: 'default', Icon: null },
  valid: { label: 'Verified', color: 'success', Icon: CircleCheck },
  'not-connected': { label: 'Unverified', color: 'info', Icon: Info },
  'not-found': { label: 'Not Found', color: 'warning', Icon: TriangleAlert },
} as const;

export function ScenarioStatusCard({
  scenarioUUID,
  scenarioName,
}: ScenarioCardProps) {
  const { getScenario } = useRangeApi();

  const { data, isPending } = getScenario(scenarioUUID);

  if (!scenarioName || !scenarioUUID) {
    return (
      <Stack
        direction="row"
        gap={1}
        mt={1}
        alignItems="center"
        color="text.secondary"
      >
        <FolderOpen size={controlSizes.smallIcon} />
        <Typography variant="body2">No scenario selected</Typography>
      </Stack>
    );
  }

  const state: ValidationState = !data
    ? 'not-connected'
    : isPending
      ? 'loading'
      : data?.status === 200
        ? 'valid'
        : 'not-found';

  const scenario = data?.status === 200 ? data.body : null;
  const displayName = scenario?.name ?? scenarioName;
  const { label, color, Icon } = states[state];
  return (
    <Stack role="status" gap={1} mt={1}>
      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
        <Typography
          variant="body2"
          fontWeight="medium"
          sx={{ overflowWrap: 'anywhere' }}
        >
          {displayName ?? 'Unnamed Scenario'}
        </Typography>
        <Chip
          label={label}
          color={color}
          variant="outlined"
          size="small"
          icon={
            Icon ? (
              <Icon size={controlSizes.smallIcon} />
            ) : (
              <CircularProgress size={controlSizes.smallIcon} />
            )
          }
        />
      </Stack>
      <Box>
        {scenarioUUID && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{
              fontFamily: 'var(--rc-mono)',
              overflowWrap: 'anywhere',
              display: 'block',
            }}
          >
            {scenarioUUID}
          </Typography>
        )}

        {state === 'not-found' && scenarioUUID && (
          <Typography variant="caption" color="warning.main" display="block">
            This scenario UUID was not found in the current environment.
          </Typography>
        )}

        {state === 'not-connected' && scenarioUUID && (
          <Typography variant="caption" color="info.main" display="block">
            This scenario could not be verified because scenario validation is
            not connected in this environment.
          </Typography>
        )}

        {(scenario?.description || scenario?.author) && (
          <>
            <Divider sx={{ my: 0.25 }} />
            {scenario.description && (
              <Typography
                variant="caption"
                color="text.secondary"
                display="block"
              >
                {scenario.description}
              </Typography>
            )}
            {scenario.author && (
              <Typography
                variant="caption"
                color="text.secondary"
                display="block"
              >
                Author: {scenario.author}
              </Typography>
            )}
          </>
        )}
      </Box>
    </Stack>
  );
}
