import { Box, useTheme } from '@mui/material';

export function Card({ name }: { name: string }) {
  const theme = useTheme();
  return (
    <Box
      sx={{
        fontFamily: `${theme.typography.fontFamily}`,
        borderColor: `var(--${name}, #fff)`,
      }}
    >
      Card
    </Box>
  );
}
