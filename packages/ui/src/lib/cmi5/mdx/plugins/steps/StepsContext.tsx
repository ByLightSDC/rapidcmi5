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
   * The start of the ids that link each step of this block to its panel.
   */
  idPrefix: string;
}

/**
 * React Context for managing stepper state in a stepper interface.
 *
 * Provides shared access to:
 * - `step`: The currently active stepper index.
 * - `idPrefix`: The start of the ids of the steps and their panels.
 */
export const StepsContext = createContext<iStepsContext>({} as iStepsContext);
