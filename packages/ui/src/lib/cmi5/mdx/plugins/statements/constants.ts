import { blockLayout, presetLayout } from '../../../../styles/theme/blocks';
import { StatementPreset } from './types';

/**
 * Available statements layout presets.
 */
export const STATEMENT_PRESETS: StatementPreset[] = [
  {
    id: '1',
    name: 'Compact & Centered',
    thumbnailWidth: presetLayout.thumbnail.compact,
    thumbnailHeight: presetLayout.thumbnail.height,
  },
  {
    id: '2',
    name: 'Centered',
    thumbnailWidth: presetLayout.thumbnail.wide,
    thumbnailHeight: presetLayout.thumbnail.height,
  },
  {
    id: '3',
    name: 'Left Aligned',
    thumbnailWidth: presetLayout.thumbnail.wide,
    thumbnailHeight: presetLayout.thumbnail.height,
  },
  {
    id: '4',
    name: 'Left Aligned & Emphasis',
    thumbnailWidth: presetLayout.thumbnail.wide,
    thumbnailHeight: presetLayout.thumbnail.height,
  },
  {
    id: '5',
    name: 'Key point',
    thumbnailWidth: presetLayout.thumbnail.wide,
    thumbnailHeight: presetLayout.thumbnail.height,
  },
];

export const DEFAULT_STATEMENT = `Stop chasing every alert in the queue. Step back, breathe, and look at the full picture. The signal is there. The pattern is clear. There's a threat to neutralize.`;

/**
 * Font styles for each statement layout preset
 */
export const statementFontPresets = {
  '5': {
    fontSize: blockLayout.statement.text,
    fontWeight: undefined,
    fontLineHeight: undefined,
    textAlign: 'left',
  },
  '1': {
    fontSize: presetLayout.text.small,
    fontWeight: undefined,
    fontLineHeight: undefined,
    textAlign: 'center',
  },
  '2': {
    fontSize: presetLayout.text.display,
    fontWeight: 200,
    fontLineHeight: 1.3,
    textAlign: 'center',
  },
  '3': {
    fontSize: presetLayout.text.display,
    fontWeight: 200,
    fontLineHeight: 1.3,
    textAlign: 'left',
  },
  '4': {
    fontSize: presetLayout.text.large,
    fontWeight: undefined,
    fontLineHeight: undefined,
    textAlign: 'left',
  },
};
