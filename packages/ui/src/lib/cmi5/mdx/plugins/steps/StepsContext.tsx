import { createContext } from 'react';

/**
 * Context shared by stepper components to manage selection and focus.
 */
export interface iStepsContext {
  /**
   * The index of the currently active step.
   * This is typically used to determine which stepper panel to display.
   */
  step: number;
  /**
   * This prefix links each step of this block to its panel.
   */
  idPrefix: string;
  alignmentSlot?: HTMLElement | null;
}

/**
 * React Context for managing stepper state in a stepper interface.
 *
 * Provides shared access to:
 * - `step`: The currently active stepper index.
 * - `idPrefix`: This prefix links each step to its panel.
 */
export const StepsContext = createContext<iStepsContext>({} as iStepsContext);
