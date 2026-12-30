import { Box, styled, type BoxProps } from '@mui/material';
import { productTokens } from '../styles/theme/tokens';
import { activityLayout } from '../styles/theme/activities';

export const ActivityCard = styled(Box)({
  border: 'var(--rc-learner-rule)',
  borderRadius: 'var(--rc-panel-radius)',
  backgroundColor: 'var(--rc-panel)',
  color: 'var(--rc-text)',
  boxShadow: 'var(--rc-shadow)',
  minWidth: 0,
  overflowWrap: 'anywhere',
});

export function ActivityBody(props: BoxProps) {
  return (
    <Box px={activityLayout.padding} py={activityLayout.bodyInset} {...props} />
  );
}

export const ActivityBand = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: theme.spacing(1),
  minHeight: activityLayout.bandHeight,
  boxSizing: 'border-box',
  paddingBlock: theme.spacing(0.5),
  paddingInline: 'var(--rc-panel-pad)',
  backgroundColor: 'var(--rc-tint)',
  color: 'var(--rc-link)',
  fontSize: productTokens.font.size.tip,
  fontWeight: 'var(--rc-heading-weight)',
  borderStartStartRadius: 'inherit',
  borderStartEndRadius: 'inherit',
}));

export const ActivityHeading = styled('div')({
  fontFamily: 'var(--rc-heading-font)',
  fontWeight: 'var(--rc-heading-weight)',
  fontSize: productTokens.font.size.m,
  lineHeight: activityLayout.headingLeading,
  letterSpacing: 'var(--rc-prose-heading-tracking)',
  color: 'var(--rc-heading)',
  '& > div > p': { font: 'inherit', color: 'inherit', margin: 0 },
});
