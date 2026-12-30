import { alpha } from '@mui/material/styles';

export const activity = {
  badgeRadius: '6px',
  optionRadius: 1,
  optionHeight: 48,
  cardRadius: '10px',
  labelRadius: '5px',
  ruleWidth: '1px',
  ksatCodeWidth: 125,
  ksatLabelWidth: 350,
  scenarioColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  descriptionWidth: 640,
};

const correct = '#22c55e';
const partial = '#f59e0b';
const incorrect = '#ef4444';
export const quizFeedback = {
  correctBackground: alpha(correct, 0.08),
  correctBorder: alpha(correct, 0.2),
  partial: {
    bgcolor: alpha(partial, 0.06),
    border: 1,
    borderColor: alpha(partial, 0.12),
  },
  incorrect: {
    bgcolor: alpha(incorrect, 0.06),
    border: 1,
    borderColor: alpha(incorrect, 0.12),
  },
};
