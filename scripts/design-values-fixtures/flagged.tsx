import { Box, Typography } from '@mui/material';

export function Card({ wide }: { wide: boolean }) {
  return (
    <Box
      sx={{
        fontSize: 14,
        fontWeight: 600,
        lineHeight: 1.5,
        letterSpacing: '0.02em',
        borderRadius: '4px',
        m: wide ? '1rem' : 0,
        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.2)',
        fontFamily: 'Roboto, sans-serif',
        color: 'red',
      }}
    >
      <Typography fontSize="0.75rem">Card</Typography>
    </Box>
  );
}
