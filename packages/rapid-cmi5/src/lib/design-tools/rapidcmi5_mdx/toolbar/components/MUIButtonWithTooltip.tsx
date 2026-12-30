import { compactToolHeight } from '@rapid-cmi5/ui';
import {
  alpha,
  ButtonProps,
  IconButton,
  Tooltip,
  useTheme,
} from '@mui/material';

import { tooltipStyle } from '../../styles/styles';

/**
 * MUI Button
 * @returns
 */
export const MUIButtonWithTooltip = ({
  children,
  className,
  disabled,
  testId,
  title,
  onClick,
  sx,
  styles,
}: ButtonProps & { styles?: ButtonProps['style']; testId?: string }) => {
  const theme = useTheme();
  return (
    <Tooltip title={title} {...tooltipStyle}>
      <IconButton
        className={className}
        data-testid={testId}
        sx={{
          height: compactToolHeight,
          ...sx,
          // The older filled symbols use a fixed fill instead of currentColor.
          '&&:disabled': {
            color: theme.palette.action.disabled,
            '& svg:not(.lucide)': { fill: theme.palette.action.disabled },
          },
          '&:hover': {
            backgroundColor: alpha(theme.palette.primary.light, 0.4),
          },
        }}
        style={styles}
        disabled={disabled}
        size={'small'}
        onClick={onClick}
      >
        {children}
      </IconButton>
    </Tooltip>
  );
};
