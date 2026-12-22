import { createContext } from 'react';

/* MUI */
import { Orientation } from '@mui/material/Stepper';

/**
 * @interface IStepperContext
 */
interface IStepperContext {
  activeStep: number;
  completed?: boolean[];
  isStepperEnabled?: boolean;
  orientation?: Orientation;
  steps?: string[];
  stepsCompleted?: boolean[];
  stepsDisabled?: boolean[];
  stepErrors?: boolean[];
  stepLabels?: string[];
  stepTitles?: string[];
  stepWidth?: number | string;
  setCurrentStep: (whichStep: number) => void;
  setStepErrors: (errors: boolean[]) => void;
}

/** @constant
 * Context for bookmarks
 *  @type {React.Context<IStepperContext>}
 */
export const StepperContext = createContext<IStepperContext>(
  {} as IStepperContext, // this allows us to create the context without having to default values
);
