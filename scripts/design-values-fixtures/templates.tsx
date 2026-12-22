import { Box } from '@mui/material';

export function Card({ opacity, wide }: { opacity: number; wide: boolean }) {
  return (
    <Box
      sx={{
        color: `red`,
        background: `rgba(0,0,0,${opacity})`,
        fontSize: `${wide ? '18px' : '14px'}`,
      }}
    >
      Card
    </Box>
  );
}
