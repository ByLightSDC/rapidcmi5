import { productTokens } from './tokens';

export const calloutLayout = {
  text: 15,
  narrow: '@container callout (max-width: 228px)',
  leading: 1.65,
  icon: productTokens.font.size.s,
  gap: 11,
  edge: 3,
  radius: '3px 10px 10px 3px',
  inset: productTokens.space.panel,
  block: 16,
  separation: 6,
};

export const calloutColors = {
  light: {
    blue: { ink: '#215dcc', background: '#eaf3ff', edge: '#417ded' },
    teal: { ink: '#04746f', background: '#e9f8f6', edge: '#12a79a' },
    green: { ink: '#117445', background: '#eaf8ef', edge: '#2b9a62' },
    amber: { ink: '#9a5605', background: '#fff5e3', edge: '#de8917' },
    red: { ink: '#b42a3d', background: '#fff0f1', edge: '#db465c' },
    violet: { ink: '#7040c1', background: '#f4efff', edge: '#895ade' },
    slate: { ink: '#52627b', background: '#f0f3f8', edge: '#8999b2' },
  },
  dark: {
    blue: { ink: '#91baff', background: '#162b4a', edge: '#6899ff' },
    teal: { ink: '#63ddcf', background: '#102e33', edge: '#28baae' },
    green: { ink: '#7ede9f', background: '#102f2a', edge: '#44bf80' },
    amber: { ink: '#ffc16a', background: '#342819', edge: '#f1a639' },
    red: { ink: '#ff99a4', background: '#392027', edge: '#fc7687' },
    violet: { ink: '#c4a7ff', background: '#292342', edge: '#a884f2' },
    slate: { ink: '#b1c2dc', background: '#1c293c', edge: '#849ab9' },
  },
};

/** The callout choices use the same tints as the blocks they insert or change. */
export const calloutPicker = {
  paper: {
    width: 910,
    borderRadius: '17px',
    padding: '24px 28px 28px',
    '@media (max-width:585px)': { padding: '14px 17px 20px' },
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
    padding: 0,
    gap: '12px',
    '@media (max-width:810px)': {
      gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
    },
    '@media (max-width:585px)': {
      gridTemplateColumns: 'minmax(0,1fr)',
      gap: '10px',
    },
  },
  button: {
    position: 'absolute',
    top:
      calloutLayout.separation +
      calloutLayout.block +
      (calloutLayout.text * calloutLayout.leading -
        productTokens.minHeight.control) /
        2,
    left:
      calloutLayout.edge +
      calloutLayout.inset +
      (calloutLayout.icon - productTokens.minHeight.control) / 2,
    width: productTokens.minHeight.control,
    height: productTokens.minHeight.control,
    zIndex: 101,
  },
};
export function calloutTile(tone: {
  ink: string;
  background: string;
  edge: string;
}) {
  return {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    justifyContent: 'center',
    whiteSpace: 'normal',
    gap: '5px',
    padding: '15px 16px',
    minHeight: 92,
    borderRadius: calloutLayout.radius,
    borderInlineStart: `${calloutLayout.edge}px solid ${tone.edge}`,
    color: 'var(--rc-text)',
    backgroundColor: tone.background,
    fontSize: productTokens.font.size.tip,
    lineHeight: 1.45,
    '& strong': {
      display: 'flex',
      alignItems: 'center',
      gap: '9px',
      fontSize: calloutLayout.text,
      fontWeight: 600,
      color: 'var(--rc-heading)',
    },
    '&.Mui-selected, &:hover, &.Mui-focusVisible, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible':
      {
        backgroundColor: tone.background,
        outline: `var(--rc-focus-width) solid ${tone.edge}`,
        outlineOffset: 1,
      },
    '&.Mui-focusVisible, &.Mui-selected.Mui-focusVisible': {
      outlineColor: 'var(--rc-focus)',
    },
  };
}

/** Older lessons and the public alert helpers use these original colours. */
export const legacyCallout = {
  example: '#CBB8FE',
  quote: '#808080BF',
  info: { fill: '#03a9f41A', border: '#03a9f4' },
  success: { fill: '#4caf501A', border: '#4caf50' },
  warning: { fill: '#ff98001A', border: '#ff9800' },
  error: { fill: '#EF53501A', border: '#EF5350' },
};
