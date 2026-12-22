import { createProductTheme } from './theme/ProductThemeProvider';
import { productTokens } from './theme/tokens';

export const primaryDateStyle = 'MM/dd/yyyy';
export const primaryTimeStyle = 'H:mm';
export const timeStyleWithSeconds = 'H:mm:ss';

export const fieldMarginTop = `${productTokens.space.small}px`;

// The shared light theme is the product theme, so every value comes from the tokens.
export const lightTheme = createProductTheme('light');
