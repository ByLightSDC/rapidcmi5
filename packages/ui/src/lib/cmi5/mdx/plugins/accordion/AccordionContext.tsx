import { createContext, type ReactNode } from 'react';
import type { Block } from '../shared/useSections';

/**
 * Context shared by the sections of an accordion.
 */
export interface iAccordionContext {
  /**
   * The numbers of the open sections.
   */
  openSections: number[];
  header?: ReactNode;
  addSlot?: HTMLElement | null;
  /**
   * Opens a closed section and closes an open one.
   */
  toggleSection: (section: number) => void;
  /**
   * The accordion on the slide and the number of its sections. It is missing
   * when its sections cannot be changed here.
   */
  editable?: Block & { count: number };
}

/**
 * React Context for the sections of an accordion. A section outside of one has
 * no context and opens by itself.
 */
export const AccordionContext = createContext<iAccordionContext | undefined>(
  undefined,
);
