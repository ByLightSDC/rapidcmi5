/* MUI */

import { controlSizes } from '../../styles/theme/controls';
import Tab, { TabProps } from '@mui/material/Tab';
import { SxProps } from '@mui/system';

export interface BrandedTabProps extends TabProps {
  label?: string;
  href?: string;
  sxProps?: SxProps;
}

export function TabMainUi(props: BrandedTabProps) {
  const { sxProps, ...subset } = props;

  return (
    <Tab
      {...subset}
      sx={{
        maxHeight: controlSizes.compact,
        minHeight: 0,
        height: controlSizes.compact,
        width: 'auto',
        minWidth: 0,
        paddingLeft: 1.5,
        paddingRight: 1.5,
        margin: 0,
        marginLeft: 0.5,
        marginRight: 0.5,
        ...sxProps,
      }}
    />
  );
}
