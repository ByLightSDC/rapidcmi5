import { alpha } from '@mui/material/styles';
import { productTokens } from './tokens';

const { space, focusWidth, radius } = productTokens;
const audioAccent = '#3c84f4';
const playing = '#4caf50';
const halfRadius = radius.control / 2;

export const blockEditor = {
  layoutFocus: '1px dashed gray',
  placeholder: {
    backgroundColor: '#f0f0f0',
    color: '#666',
    border: `${focusWidth}px dashed #ccc`,
    borderRadius: halfRadius,
    textAlign: 'center',
  },
  videoPlaceholderHeight: 200,
  placeholderIcon: space.page * 2,
  audioControlHeight: 54,
  audio: {
    padding: space.small,
    borderWidth: focusWidth,
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderRadius: halfRadius,
    backgroundColor: 'transparent',
  },
  selectedAudio: {
    borderColor: audioAccent,
    backgroundColor: alpha(audioAccent, 0.05),
  },
} as const;

// The editor also renders block controls in portals outside the writing surface.
export const blockVariables = {
  '--rc-placeholder-bg': blockEditor.placeholder.backgroundColor,
  '--rc-placeholder-border': blockEditor.placeholder.border,
  '--rc-placeholder-text': blockEditor.placeholder.color,
  '--rc-block-radius': `${halfRadius}px`,
  '--rc-block-rule': '1px',
  '--rc-block-inset': `${space.row / 2}px`,
  '--rc-audio-accent': audioAccent,
  '--rc-transcript-height': '240px',
  '--rc-transcript-line': alpha('#000', 0.12),
  '--rc-transcript-time': alpha('#000', 0.55),
  '--rc-transcript-hover': alpha(audioAccent, 0.08),
  '--rc-transcript-active': alpha(audioAccent, 0.16),
  '--rc-video-accent': '#1976d2',
  '--rc-video-grip': '10px',
  '--rc-image-grip': '7px',
  '--rc-drop-line': '3px',
  '--rc-order-inset': '-10px',
  '--rc-order-bg': '#d0d0d0',
  '--rc-order-text': '#666',
  '--rc-order-font': '11px',
  '--rc-order-small-font': '10px',
  '--rc-order-shadow': '0 1px 3px rgba(0, 0, 0, 0.2)',
  '--rc-order-hover-shadow': '0 2px 5px rgba(0, 0, 0, 0.25)',
  '--rc-order-selected': '#f4b183',
  '--rc-order-selected-text': productTokens.surface.light.text,
  '--rc-order-selected-shadow': '0 2px 6px rgba(0, 0, 0, 0.3)',
  '--rc-order-playing': playing,
  '--rc-order-glow': alpha(playing, 0.4),
};
