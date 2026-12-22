import { Box } from '@mui/material';

// A comment that names #3C59A2 never counts.
/* Neither does rgba(0, 0, 0, 0.5) or font-size 12px in a block comment. */
export function Card() {
  return (
    <Box
      sx={{
        p: 2,
        px: 3,
        borderRadius: 1,
        gap: 1,
        margin: 0,
        width: '50%',
        color: 'var(--rc-text, #fff)',
        backgroundColor: 'background.paper',
        fontSize: 'inherit',
        borderColor: 'transparent',
      }}
    >
      Card
    </Box>
  );
}
