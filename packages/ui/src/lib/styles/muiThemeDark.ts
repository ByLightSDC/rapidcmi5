import { createLegacyTheme } from './theme/legacy';
import { productTokens } from './theme/tokens';

export const primaryDateStyleDark = 'MM/dd/yyyy';
export const primaryTimeStyleDark = 'H:mm';
export const timeStyleWithSecondsDark = 'H:mm:ss';

export const dividerColorDark = productTokens.surface.dark.divider;

// The shared dark theme takes every colour and type value from the tokens and keeps
// the older control sizes.
export const darkTheme = createLegacyTheme('dark');
