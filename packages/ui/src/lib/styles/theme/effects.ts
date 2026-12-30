import type { CSSProperties } from 'react';
import { controlSizes } from './controls';

export const defaultEffectColour = '#0adf0dff';

export const animationOrder = {
  block: {
    top: -10,
    left: -10,
    size: 24,
    fontSize: controlSizes.badgeText,
    padding: '0 4px',
    shadow: '0 1px 3px rgba(0,0,0,0.2)',
    selectedShadow: '0 2px 6px rgba(0,0,0,0.3)',
    actionRadius: '4px',
  },
  inline: {
    top: -12,
    left: -6,
    size: 18,
    fontSize: 9,
    padding: '0 3px',
    shadow: '0 1px 2px rgba(0,0,0,0.2)',
    selectedShadow: '0 2px 4px rgba(0,0,0,0.3)',
    actionRadius: '3px',
  },
};

type Placement = keyof typeof animationOrder;

export function orderBadge(
  placement: Placement,
  selected: boolean,
  hovered: boolean,
): CSSProperties {
  const layout = animationOrder[placement];
  return {
    position: 'absolute',
    top: layout.top,
    left: layout.left,
    minWidth: layout.size,
    height: layout.size,
    padding: layout.padding,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: layout.fontSize,
    fontWeight: 'bold',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    backgroundColor: selected ? '#f4b183' : '#d0d0d0',
    color: selected ? '#000' : '#666',
    border: '2px solid #fff',
    borderRadius: 2,
    cursor: 'pointer',
    zIndex: selected ? 20 : 10,
    userSelect: 'none',
    boxShadow: selected ? layout.selectedShadow : layout.shadow,
    opacity: hovered || selected ? 1 : 0.85,
    transform: selected ? 'scale(1.05)' : 'scale(1)',
    transition: 'all 0.2s ease',
  };
}

export function orderAction(placement: Placement) {
  const layout = animationOrder[placement];
  return {
    position: 'absolute',
    left: layout.left + layout.size + 2,
    top: layout.top,
    borderRadius: layout.actionRadius,
    display: 'flex',
    border: 1,
    borderColor: 'divider',
    backgroundColor: 'background.paper',
  };
}

export const celebrationColours = [
  '#1D9E75',
  '#639922',
  '#378ADD',
  '#7F77DD',
  '#FAC775',
  '#F0997B',
];

export const smokeColour = (grey: number, opacity: number) =>
  `rgba(${grey},${grey},${grey},${opacity})`;

export const effectVisibilityMargin = '2px';
