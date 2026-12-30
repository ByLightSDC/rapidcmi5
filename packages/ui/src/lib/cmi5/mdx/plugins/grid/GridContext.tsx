import { createContext } from 'react';

/** The active cell sends its alignment controls to the header above the grid. */
export const GridContext = createContext<{
  cards: boolean;
  alignmentSlot: HTMLElement | null;
  active: number;
  select: (index: number) => void;
} | null>(null);
