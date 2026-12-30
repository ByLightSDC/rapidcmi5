import { Chip, Typography } from '@mui/material';

export function ResultBadge({ correct }: { correct?: boolean }) {
  if (correct === undefined)
    return <Typography variant="body2">Not graded</Typography>;
  return (
    <Chip
      size="small"
      variant="outlined"
      color={correct ? 'success' : 'error'}
      label={correct ? 'Correct' : 'Incorrect'}
    />
  );
}
