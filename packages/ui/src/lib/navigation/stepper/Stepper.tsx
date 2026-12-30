/* eslint-disable-next-line @typescript-eslint/no-explicit-any */

/* MUI */
import { productTokens } from '../../styles/theme/tokens';
import { formLayout } from '../../styles/theme/forms';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Stepper, { Orientation } from '@mui/material/Stepper';
import Step from '@mui/material/Step';
import StepButton from '@mui/material/StepButton';
import Typography from '@mui/material/Typography';

/* Icons */
import { CircleAlert } from 'lucide-react';
import { controlSizes } from '../../styles/theme/controls';

/* Constants */
import {
  defaultHorizontalStepperWidth,
  defaultStepperOrientation,
  defaultVerticalStepperWidth,
} from './constants';
import { Paper } from '@mui/material';

/* eslint-disable-next-line */
export interface StepperProps {
  activeStep?: number;
  labels?: string[];
  steps: string[];
  completed: boolean[];
  disabled: boolean[];
  hasErrors?: boolean[];
  orientation?: Orientation;
  title?: string;
  width?: string | number;
  onStepChange?: (arg0: number) => void;
}

const errorIcon = (
  <CircleAlert
    aria-hidden
    size={controlSizes.icon}
    color="var(--rc-critical)"
    name="error-info"
  />
);

export function StepperUi(props: StepperProps) {
  const {
    activeStep = -1,
    labels = [],
    steps,
    completed,
    disabled,
    hasErrors = [],
    orientation = defaultStepperOrientation,
    title = '',
    width = orientation === 'horizontal'
      ? defaultHorizontalStepperWidth
      : defaultVerticalStepperWidth,
    onStepChange,
  } = props;

  const handleStep = (stepIndex: number) => () => {
    if (onStepChange) {
      onStepChange(stepIndex);
    }
  };

  if (steps.length === 0) {
    return <Box sx={{ width: width }}>No Steps Found</Box>;
  }

  return (
    <Paper
      className="paper-form"
      sx={{
        backgroundColor: 'background.default',
        flexDirection: orientation === 'horizontal' ? 'row' : 'column',
        width: width,
        minWidth: width,
        margin: 1.5,
        padding: 1.5,
        paddingTop: 3,
      }}
      elevation={0}
      variant="outlined"
      data-testid="stepper-ui"
    >
      {title && (
        <Typography
          variant={orientation === 'horizontal' ? 'h3' : 'h5'}
          sx={
            orientation === 'horizontal'
              ? {
                  width: 'auto',
                  p: 1,
                  pt: 1.5,
                  textTransform: 'uppercase',
                }
              : {
                  width: '100%',
                  p: 1,
                  pl: 0,
                }
          }
        >
          {title}
        </Typography>
      )}
      <nav>
        <Stepper
          activeStep={activeStep}
          //nonLinear={true}//REF if we don't want it to checkmark steps when we go to next
          orientation={orientation}
          connector={
            <div
              style={{
                height: formLayout.stepper.connector,
                width: formLayout.stepper.connector,
              }}
            />
          }
        >
          {steps.map((label, index) => {
            let optionalNode = <></>;
            const stepError =
              hasErrors?.length > index && hasErrors[index] === true;
            if (labels?.length > index) {
              optionalNode = (
                <Typography
                  variant="caption"
                  className="clipped-text"
                  sx={{
                    maxWidth: formLayout.stepper.step,
                    display: 'inline-block', // so maxWidth will apply to span created in list item
                  }}
                >
                  {labels[index]}
                </Typography>
              );
            }

            return (
              <Step
                key={index}
                completed={completed[index]}
                disabled={disabled[index]}
              >
                <StepButton
                  icon={stepError ? errorIcon : undefined}
                  optional={optionalNode}
                  color="inherit"
                  onClick={handleStep(index)}
                >
                  {label}
                  {activeStep === index && (
                    <Divider
                      orientation="horizontal"
                      variant="fullWidth"
                      sx={{
                        boxShadow: 0,
                        backgroundColor: 'primary.main',
                        borderBottomWidth: productTokens.focusWidth * 2,
                        margin: 0.5,
                        borderRadius: 'var(--rc-panel-radius)',
                      }}
                    />
                  )}
                </StepButton>
              </Step>
            );
          })}
        </Stepper>
      </nav>
    </Paper>
  );
}

export default StepperUi;
