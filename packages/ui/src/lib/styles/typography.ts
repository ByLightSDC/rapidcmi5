import { productTokens } from './theme/tokens';

const { size, headingWeight } = productTokens.font;

export const drawerHeaderVariant = 'h2';
export const drawerHeaderStyles = {
  color: 'primary.main',
  flex: 1,
  marginLeft: 1,
  fontSize: size.h4,
  fontWeight: headingWeight,
};
export const drawerTitleVariant = 'h3';
export const drawerTitleStyles = {
  fontSize: size.h5,
  fontWeight: headingWeight,
};
export const drawerSubTitleVariant = 'h4';
export const drawerSubTitleStyles = {
  fontSize: size.h6,
  fontWeight: headingWeight,
};
