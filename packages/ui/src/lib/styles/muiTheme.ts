import { createLegacyTheme } from './theme/legacy';
import { productTokens } from './theme/tokens';

export const primaryDateStyle = 'MM/dd/yyyy';
export const primaryTimeStyle = 'H:mm';
export const timeStyleWithSeconds = 'H:mm:ss';

export const fieldMarginTop = `${productTokens.space.small}px`;

// The shared light theme takes every colour and type value from the tokens and keeps
// the older control sizes.
export const lightTheme = createLegacyTheme('light');
