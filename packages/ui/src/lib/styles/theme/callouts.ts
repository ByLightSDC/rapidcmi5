import { productTokens } from './tokens';

export const calloutLayout = {
  text: 15,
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
