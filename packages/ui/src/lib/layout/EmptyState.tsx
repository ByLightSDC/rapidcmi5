import { type ComponentType, type ReactNode } from 'react';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { productTokens } from '../styles/theme/tokens';

export function EmptyState({
  Icon,
  title,
  hint,
  action,
}: {
  Icon: ComponentType<{ size?: number | string }>;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <Stack
      alignItems="center"
      textAlign="center"
      gap="var(--rc-row)"
      px={2}
      py="calc(2 * var(--rc-page-pad))"
    >
      <Typography
        component="span"
        color="primary"
        display="flex"
        aria-hidden="true"
      >
        <Icon size={productTokens.font.size.xl} />
      </Typography>
      <Typography variant="h2" fontSize={productTokens.font.size.m}>
        {title}
      </Typography>
      {hint && (
        <Typography variant="body2" color="text.secondary">
          {hint}
        </Typography>
      )}
      {action}
    </Stack>
  );
}
