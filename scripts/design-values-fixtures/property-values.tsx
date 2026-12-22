import { Box, Theme } from '@mui/material';

export function Card({ wide }: { wide: boolean }) {
  return (
    <Box
      sx={{
        padding: (theme: Theme & { wide?: boolean }) =>
          theme.wide ? '17px' : '2rem',
        margin: () => {
          if (wide) {
            return '3px';
          }
          return 0;
        },
        borderColor: { xs: 'blue', md: 'divider' },
        border: '1px solid red',
      }}
    >
      Card
    </Box>
  );
}
