import { playerBase } from '../../playerBase';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { learnerLayout, surfaceMode } from '../../../../styles/theme';

/** Keep the course artwork when it supplies a logo for the current mode. */
export default function CourseLogo({
  path,
  bar,
}: {
  path?: string;
  bar?: string;
}) {
  const { palette, nav } = useTheme();
  const phone = useMediaQuery(learnerLayout.phoneWindow);
  const surface =
    bar && phone ? nav.tabPanel : (bar ?? palette.background.default);
  const variant =
    surfaceMode(surface, palette.mode) === 'dark' ? 'Dark' : 'Light';
  return (
    <Box
      component="img"
      alt={path ? 'Course or Logo' : 'RapidCMI5'}
      src={
        path ||
        new URL(
          `assets/bylight/RapidCMI5_Wordmark_${variant}.svg`,
          playerBase(),
        ).href
      }
      sx={{
        display: 'block',
        height: learnerLayout.logoHeight,
        maxWidth: '100%',
        objectFit: 'contain',
        objectPosition: 'left',
        ...(!path && {
          width: learnerLayout.brandWidth,
          [`@media ${learnerLayout.compactWindow}`]: {
            width: learnerLayout.compactBrandWidth,
          },
        }),
      }}
    />
  );
}
