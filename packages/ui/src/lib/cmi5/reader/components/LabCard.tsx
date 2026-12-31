import type { ComponentType, ReactNode } from 'react';
import { Box, Typography, type SxProps } from '@mui/material';
import { controlSizes, learnerLayout } from '../../../styles/theme';

/** The frame of a lab in the lesson. The soft part on top names the lab. */
export function LabCard({
  Icon,
  overline,
  header,
  children,
  sx,
  testId,
}: {
  Icon: ComponentType<{ size?: string | number }>;
  overline: string;
  header: ReactNode;
  children: ReactNode;
  sx?: SxProps;
  testId?: string;
}) {
  return (
    <Box
      data-testid={testId}
      sx={{
        ...sx,
        '--rc-task-icon': `${controlSizes.headerIcon}px`,
        padding: 0,
        borderRadius: `${learnerLayout.labRadius}px`,
        overflow: 'hidden',
        border: 'var(--rc-learner-rule)',
        boxShadow: 'var(--rc-shadow)',
      }}
    >
      <Box
        sx={{
          paddingInline: { xs: 2, sm: `${learnerLayout.labInset}px` },
          paddingBlock: { xs: 2, sm: 2.875 },
          borderBottom: 1,
          borderColor: 'divider',
          backgroundColor: 'var(--rc-tint)',
        }}
      >
        <Typography
          color="var(--rc-link)"
          variant="body2"
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            marginBottom: 1.875,
            fontSize: controlSizes.text,
            lineHeight: 'var(--rc-prose-leading)',
            fontWeight: 600,
          }}
        >
          <Icon size={controlSizes.headerIcon} />
          {overline}
        </Typography>
        {header}
      </Box>
      <Box
        sx={{
          paddingInline: { xs: 2, sm: `${learnerLayout.labInset}px` },
          paddingBlock: { xs: 2, sm: 2.75 },
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

export function LabName({ name }: { name: string }) {
  return (
    <Typography
      color="text.primary"
      variant="h3"
      component="h2"
      fontSize={learnerLayout.lab.nameText}
      lineHeight={learnerLayout.lab.nameLeading}
      sx={{ fontWeight: 600, overflowWrap: 'anywhere', mb: 1.125 }}
    >
      {name}
    </Typography>
  );
}
