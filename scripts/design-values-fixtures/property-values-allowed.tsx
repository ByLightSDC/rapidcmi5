import { Box, useTheme } from '@mui/material';

export function Card({ mode }: { mode: string }) {
  const theme = useTheme();
  return (
    <Box
      sx={{
        color:
          mode === 'red'
            ? theme.palette.error.main
            : theme.palette.text.primary,
        bgcolor: 'grey.100',
        borderColor: 'common.white',
      }}
    >
      Card
    </Box>
  );
}
