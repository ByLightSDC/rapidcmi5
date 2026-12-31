import Box from '@mui/material/Box';
import { Image } from 'lucide-react';

/** The placeholder occupies the image frame while the picture loads. */
export function ImagePlaceholder() {
  return (
    <Box
      sx={{
        border: 'var(--rc-focus-width) dashed',
        p: 6,
        m: 1.5,
        width: 'fit-content',
        height: 'fit-content',
      }}
    >
      <Image aria-hidden />
    </Box>
  );
}
