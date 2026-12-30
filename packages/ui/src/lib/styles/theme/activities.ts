import { controlSizes } from './controls';

export const activityLayout = {
  codeMinHeight: 160,
  codeInitialLimit: 400,
  codeLineHeight: 19,
  codeInset: 20,
  scoreDiameter: 128,
  scoreText: 40,
  bandHeight: 48,
  titleLeading: 1.26,
  compactTitle: 21,
  panelPadding: { xs: 2.25, sm: 3 },
  titleInset: 18,
  titleGap: 35,
  cardGap: 26,
  target: {
    minHeight: controlSizes.target,
    minWidth: controlSizes.target,
    '@media (pointer: coarse)': {
      minHeight: controlSizes.touch,
      minWidth: controlSizes.touch,
    },
  },
  choiceHeight: 47,
  choiceText: 14,
  headingLeading: 1.4,
  padding: { xs: 1.875, sm: 3 },
  bodyInset: 2.5,
};
