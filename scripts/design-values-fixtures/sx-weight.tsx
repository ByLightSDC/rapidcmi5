import { Box, SxProps, Theme, Typography } from '@mui/material';

const headingSx: SxProps<Theme> = { fontWeight: 'bold' };
const plain = { fontWeight: 'bold' };

export function Card({ wide }: { wide: boolean }) {
  return (
    <Box sx={{ fontWeight: 'bold', '& h2': { fontWeight: 'medium' } }}>
      <Box sx={(theme) => ({ fontWeight: wide ? 'bold' : 'regular' })} />
      <Box sx={headingSx} />
      <Typography fontWeight="bold">Title</Typography>
      <span style={{ fontWeight: 'bold', ...plain }}>Plain</span>
      <Box sx={{ fontWeight: 700 }} />
      <Box sx={{ fontWeight: 'lighter' }} />
    </Box>
  );
}
