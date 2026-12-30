import { Box, Typography } from '@mui/material';

/**
 * Score Label
 * @param param0
 * @returns
 */
export function ScoreLabel({
  children,
  label,
  value,
  startIconDisplay,
}: {
  children?: JSX.Element;
  label: string;
  value: string;
  startIconDisplay?: JSX.Element;
}) {
  return (
    <Box display="flex" alignItems="center" gap={0.5} color="text.secondary">
      <Typography component="span" variant="body2">
        {label}:
      </Typography>
      {startIconDisplay}
      <Typography
        component="span"
        variant="body2"
        color="text.primary"
        fontWeight="bold"
      >
        {value}
      </Typography>
      {children}
    </Box>
  );
}
export default ScoreLabel;
