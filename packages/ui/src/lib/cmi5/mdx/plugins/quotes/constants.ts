import { presetLayout } from '../../../../styles/theme/blocks';
import { QuotePreset } from './types';

/**
 * Available quotes layout presets.
 */
export const QUOTE_PRESETS: QuotePreset[] = [
  {
    id: '1',
    name: 'Vertical',
  },
  {
    id: '2',
    name: 'Compact Vertical',
  },
  {
    id: '3',
    name: 'Horizontal',
  },
  {
    id: '4',
    name: 'Compact Horizontal',
  },
];

/**
 * Placeholder avatar image
 */
export const placeholderAvatar = './assets/images/quoteAuthorPlaceholder.png';

/** The first line return is REQUIRED!!!! */
export const DEFAULT_QUOTES = `
:::quoteContent{author="Alex Mercer, Senior Threat Intelligence Analyst" avatar="${placeholderAvatar}"}
"The question isn't whether you've been breached — it's whether you know about it yet."
:::
`;

/**
 * Font styles for each quote layout preset
 */
export const fontPresets = {
  '1': {
    fontSize: presetLayout.text.display,
    fontWeight: 200,
    authorFontSize: presetLayout.text.body,
    authorFontWeight: 250,
    fontLineHeight: 1.3,
    textAlign: 'center',
  },
  '2': {
    fontSize: presetLayout.text.compact,
    fontWeight: 400,
    authorFontSize: presetLayout.text.compact,
    authorFontWeight: 400,
    fontLineHeight: undefined,
    textAlign: 'center',
  },
  '3': {
    fontSize: presetLayout.text.body,
    fontWeight: 300,
    authorFontSize: presetLayout.text.body,
    authorFontWeight: 400,
    fontLineHeight: undefined,
    textAlign: 'left',
  },
  '4': {
    fontSize: presetLayout.text.compact,
    fontWeight: 400,
    authorFontSize: presetLayout.text.compact,
    authorFontWeight: 400,
    fontLineHeight: undefined,
    textAlign: 'left',
  },
} as const;
