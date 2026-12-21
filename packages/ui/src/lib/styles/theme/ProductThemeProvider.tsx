import { ReactNode, useMemo } from 'react';
import { createTheme, ThemeProvider } from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import { deepmerge } from '@mui/utils';
import { lightThemeOptions } from '../muiTheme';
import { darkThemeOptions } from '../muiThemeDark';
import { cssVariables, muiOptions, resolveMode } from './adapters';
import {
  ProductMode,
  ProductPreference,
  productTokens,
  ProductTokens,
} from './tokens';

/**
 * Builds the MUI theme of the authoring product for one mode from the tokens.
 * The token values are merged into the shared raw options, so the custom
 * header, navigation and input sections keep working until each screen moves
 * to the token roles.
 */
export function createProductTheme(
  mode: ProductMode,
  tokens: ProductTokens = productTokens,
) {
  const product = muiOptions(tokens, mode);
  const merged = deepmerge(
    mode === 'dark' ? darkThemeOptions : lightThemeOptions,
    product,
  );
  // The shared primary shades belong to the old blue, so the primary colour is
  // replaced instead of merged and MUI derives its light and dark shades from the token.
  const options = {
    ...merged,
    palette: { ...merged.palette, primary: product.palette.primary },
  };
  return createTheme(options);
}

const deviceDarkQuery = '(prefers-color-scheme: dark)';

/**
 * Applies the product theme and its CSS variables to the authoring UI inside it.
 * The mode follows the device while the preference is system, and an explicit
 * light or dark preference wins over the device.
 */
export function ProductThemeProvider({
  preference = 'system',
  tokens = productTokens,
  children,
}: {
  preference?: ProductPreference;
  tokens?: ProductTokens;
  children: ReactNode;
}) {
  const deviceDark = useMediaQuery(deviceDarkQuery, { noSsr: true });
  const mode = resolveMode(preference, deviceDark);
  const theme = useMemo(() => createProductTheme(mode, tokens), [mode, tokens]);
  // The variables sit on an element that takes no box of its own, so wrapping
  // a shell in this scope does not change its layout.
  const scopeStyle = useMemo(
    () => ({ display: 'contents', ...cssVariables(tokens, mode) }),
    [mode, tokens],
  );

  return (
    <ThemeProvider theme={theme}>
      <div style={scopeStyle}>{children}</div>
    </ThemeProvider>
  );
}
