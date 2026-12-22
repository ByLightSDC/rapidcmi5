import { createProductTheme } from './theme/ProductThemeProvider';
import { productTokens } from './theme/tokens';

export const primaryDateStyleDark = 'MM/dd/yyyy';
export const primaryTimeStyleDark = 'H:mm';
export const timeStyleWithSecondsDark = 'H:mm:ss';

export const dividerColorDark = productTokens.surface.dark.divider;

// The shared dark theme is the product theme, so every value comes from the tokens.
export const darkTheme = createProductTheme('dark');
