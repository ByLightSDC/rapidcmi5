import { EditorIcon, controlSizes, formatDate } from '@rapid-cmi5/ui';
import { Clock, User } from 'lucide-react';
import { Typography } from '@mui/material';
import { alpha, Box, Stack, useTheme } from '@mui/system';
import { ScenarioApi } from '@rapid-cmi5/cmi5-build-common';

export default function ScenarioOptionCard({
  scenario,
}: {
  scenario: ScenarioApi;
}) {
  const theme = useTheme();
  const textPrimary = theme.palette.text.primary;
  const textSecondary = theme.palette.text.secondary;
  const textTertiary = alpha(theme.palette.text.secondary, 0.7);

  return (
    <Box>
      <Stack spacing={1.25}>
        <Typography variant="body2" fontWeight="medium" color={textPrimary}>
          {scenario.name}
        </Typography>
        <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <EditorIcon
              as={User}
              sx={{ fontSize: controlSizes.smallIcon, color: textTertiary }}
            />
            <Typography
              variant="caption"
              sx={{ color: textSecondary, fontWeight: 500 }}
            >
              {scenario.author}
            </Typography>
          </Stack>
          {scenario?.dateEdited && (
            <Stack direction="row" spacing={0.5} alignItems="center">
              <EditorIcon
                as={Clock}
                sx={{ fontSize: controlSizes.smallIcon, color: textTertiary }}
              />
              <Typography
                variant="caption"
                sx={{ color: textSecondary, fontWeight: 500 }}
              >
                {formatDate(scenario?.dateEdited)}
              </Typography>
            </Stack>
          )}
        </Stack>

        {scenario.description && (
          <Typography
            variant="body2"
            sx={{
              color: textSecondary,
              lineHeight: 1.5,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {scenario.description}
          </Typography>
        )}
      </Stack>
    </Box>
  );
}
