import { Box, type BoxProps, ThemeProvider, useTheme } from '@mui/material';
import { createContext, useContext, useMemo } from 'react';
import {
  activityPresentation,
  fillColours,
  linkOnFill,
} from '../../../styles/theme/adapters';
import { namedColours } from '../../../styles/theme/namedColours';

const Background = createContext<string | undefined>(undefined);

/** Resolve older CSS colours and alpha against the surface directly behind the block. */
export function paintedColour(value: string, behind: string) {
  const colour = value.trim().toLowerCase();
  if (!colour || colour === 'transparent') return;
  const named = namedColours.get(colour);
  if (named) return named;
  if (fillColours(colour)[0] === colour) return colour;
  if (
    typeof document === 'undefined' ||
    !globalThis.CSS?.supports('color', colour)
  )
    return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.fillStyle = behind;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

export function useBlockBackground() {
  const theme = useTheme();
  return useContext(Background) ?? theme.palette.background.default;
}

export function useBlockColour(fill?: string | null) {
  const theme = useTheme();
  const behind = useBlockBackground();
  return useMemo(() => {
    const colour = typeof fill === 'string' && paintedColour(fill, behind);
    if (!colour) return;
    const palette = activityPresentation(theme, colour);
    return {
      colour,
      theme: palette.theme,
      style: {
        ...palette.variables,
        ...linkOnFill(colour),
        // Inline code gets its own paper from the surrounding editor theme.
        '--baseBg': 'var(--rc-subtle)',
        '--rc-inactive': palette.theme.palette.text.secondary,
        backgroundColor: colour,
        color: palette.theme.palette.text.primary,
      },
    };
  }, [behind, fill, theme]);
}

/** Keep the colour and its controls on the same rounded surface. */
export function BlockSurface({
  fill,
  style,
  ...props
}: BoxProps & { fill?: string | null }) {
  const surface = useBlockColour(fill);
  if (!surface) return <Box {...props} style={style} data-block-surface="" />;
  return (
    <Background.Provider value={surface.colour}>
      <ThemeProvider theme={surface.theme}>
        <Box
          {...props}
          data-bgcolor="true"
          data-block-surface=""
          style={{
            ...style,
            ...surface.style,
            borderRadius: 'var(--rc-panel-radius)',
          }}
        />
      </ThemeProvider>
    </Background.Provider>
  );
}
