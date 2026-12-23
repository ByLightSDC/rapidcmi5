import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ExternalLink } from 'lucide-react';
import { RC5_VERSION } from '@rapid-cmi5/cmi5-build-common';
import { RapidCmi5Icon, RapidCmi5Title } from '@rapid-cmi5/ui';

const releasesPage = 'https://github.com/ByLightSDC/rapidcmi5/releases';

/** The logo and the version. On the web it also says where the desktop app is. */
export function AboutPane({ isDesktop }: { isDesktop: boolean }) {
  return (
    <Stack sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}>
      <Box
        role="img"
        aria-label="RapidCMI5"
        sx={{
          display: 'flex',
          alignItems: 'center',
          '& svg': { fill: 'var(--rc-wordmark)' },
        }}
      >
        <RapidCmi5Icon />
        <RapidCmi5Title />
      </Box>
      <Typography variant="body2">Version {RC5_VERSION}</Typography>
      {!isDesktop && (
        <Link
          href={releasesPage}
          target="_blank"
          rel="noopener noreferrer"
          variant="body2"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 'calc(var(--rc-gap) / 2)',
          }}
        >
          Get the desktop app
          <ExternalLink size={16} aria-hidden="true" />
        </Link>
      )}
    </Stack>
  );
}
