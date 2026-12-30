/*MUI */
import { productTokens } from '../styles/theme/tokens';
import { formLayout } from '../styles/theme/forms';
import { alpha, styled, useTheme } from '@mui/material';

import Button, { ButtonProps } from '@mui/material/Button';
import Chip, { ChipProps } from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip, { TooltipProps } from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';

/*Icon */
import {
  CircleCheck,
  CircleQuestionMark,
  Copy,
  Ellipsis,
  MousePointerClick,
  X,
} from 'lucide-react';
import { controlSizes } from '../styles/theme/controls';

import {
  Alert,
  AlertProps,
  Box,
  ClickAwayListener,
  IconButton,
  IconButtonProps,
  Popper,
} from '@mui/material';
import { useMemo, useState } from 'react';

import { copyTextToClipboard } from './copy';

/*Constants */

const zOrderAboveDialog = 9999;
const defaultInfoIcon = <div />;
/**
 * ButtonInfoField
 * @param param0
 * @returns
 */
export function ButtonInfoField({
  alertProps = { icon: defaultInfoIcon, severity: 'info' },
  alertSxProps = {},
  boxProps = {},
  buttonSxProps = {},
  infoIcon = <CircleQuestionMark aria-hidden size={controlSizes.icon} />,
  name = '',
  fieldLabel,
  props = {},
  message = 'More Information',
  popperPlacement = 'top', //'left-end',
  triggerOnClick = false,
}: {
  alertProps?: AlertProps;
  alertSxProps?: any;
  boxProps?: any;
  buttonSxProps?: any;
  infoIcon?: JSX.Element;
  name?: string;
  fieldLabel?: React.ReactNode;
  props?: IconButtonProps;
  message?: string | JSX.Element;
  popperPlacement?:
    | 'auto-end'
    | 'auto-start'
    | 'auto'
    | 'bottom-end'
    | 'bottom-start'
    | 'bottom'
    | 'left-end'
    | 'left-start'
    | 'left'
    | 'right-end'
    | 'right-start'
    | 'right'
    | 'top-end'
    | 'top-start'
    | 'top';
  triggerOnClick?: boolean;
}) {
  const [anchorEl, setAnchorEl] = useState(null);
  const [isAlert, setIsAlert] = useState(false);
  const [isSticky, setIsSticky] = useState(false);
  const theme = useTheme();

  const bgColor = useMemo(() => {
    return alpha(theme.palette.info.light, 0.15);
  }, [theme.palette.info.light]);

  const bgColorPopper = useMemo(() => {
    return alpha(theme.palette.info.light, 0.25);
  }, [theme.palette.info.light]);

  const handleClick = (event: any) => {
    event.stopPropagation();
    if (triggerOnClick) {
      if (!isAlert) {
        setAnchorEl(event?.currentTarget);
        setIsAlert(true);
      }
    }
  };

  const handleCloseAlert = (event: any) => {
    event.stopPropagation();
    setIsAlert(false);
    setIsSticky(false);
  };

  const handleIn = (event: any) => {
    event.stopPropagation();
    if (!triggerOnClick && !isAlert) {
      setAnchorEl(event?.currentTarget);
      setIsAlert(true);
    }
  };

  const handleOut = (event: any) => {
    event.stopPropagation();
    if (!triggerOnClick && !isSticky) {
      setIsAlert(false);
    }
  };

  return (
    <Box
      data-field-help
      sx={{
        margin: 0.25,
        padding: 0,
        maxHeight: formLayout.helpHeight,
        display: 'flex',
        alignItems: 'center',
        ...boxProps,
      }}
    >
      <div
        style={{
          width: '80%',
          display: 'flex',
          justifyContent: 'center',
        }}
        onMouseEnter={handleIn}
        onMouseLeave={handleOut}
        onFocus={handleIn}
        onBlur={handleOut}
        onClick={handleClick}
      >
        <ButtonIcon
          name={
            name ||
            (typeof fieldLabel === 'string' && fieldLabel
              ? `About ${fieldLabel}`
              : typeof message === 'string'
                ? message
                : 'More information')
          }
          props={{ ...props }}
          sxProps={{ backgroundColor: bgColor, ...buttonSxProps }}
        >
          {infoIcon}
        </ButtonIcon>
      </div>
      <Popper
        open={isAlert}
        anchorEl={anchorEl}
        placement={popperPlacement}
        style={{ zIndex: zOrderAboveDialog }}
      >
        <ClickAwayListener onClickAway={handleCloseAlert}>
          <Box
            sx={{
              backgroundColor: 'background.paper',
              borderRadius: formLayout.groupRadius,
              margin: 0.5,
            }}
          >
            <Alert
              severity="info"
              sx={{
                backgroundColor: bgColorPopper,
                maxWidth: formLayout.helpWidth,
                whiteSpace: 'pre-wrap',
                wordWrap: 'break-word',

                ...alertSxProps,
              }}
              {...alertProps}
              action={
                <>
                  {triggerOnClick ? (
                    <IconButton
                      sx={{
                        position: 'absolute',
                        right: productTokens.space.row,
                      }}
                      aria-label="close"
                      color="inherit"
                      size="small"
                      onClick={(evt) => {
                        handleCloseAlert(evt);
                      }}
                    >
                      <X aria-hidden size={controlSizes.icon} />
                    </IconButton>
                  ) : undefined}
                </>
              }
            >
              {message}
            </Alert>
          </Box>
        </ClickAwayListener>
      </Popper>
    </Box>
  );
}

const StyledButton = styled(Button)({
  margin: 2, //REF
  padding: 0,
  //REF paddingTop: 1, //text align fix
  minHeight: formLayout.controlHeight,
});

const StyledChip = styled(Chip)(({ theme }: { theme: any }) => ({
  margin: 4,
}));

const StyledIconButton = styled(IconButton)({
  size: 'small',
});

const StyledLoadingButton = styled(Button)({
  margin: 2,
  padding: 0,
});

interface BrandedButtonProps extends ButtonProps {
  loadingText?: string;
  sxProps?: any;
  tooltip?: string;
  buttonProps?: ButtonProps;
}

/**
 * @interface BrandedChipProps
 * @extends {ChipProps}
 * @prop {any} [sxprops] SX props passed to MUI Chip
 */
interface BrandedChipProps extends ChipProps {
  sxprops?: any;
}

export function ButtonMainUi(props: BrandedButtonProps) {
  const { sxProps, ...buttonProps } = props;

  return (
    <StyledButton
      data-testid={props?.id ?? 'main-button'}
      role="button"
      type="button"
      variant="contained"
      sx={{
        borderStyle: 'solid',
        borderWidth: 1,
        borderColor: 'primary.light',
        backgroundColor: 'primary.dark',
        color: 'primary.contrastText',
        //Recent fix to make button fit child text
        minWidth: 'auto',
        paddingLeft: props.children && !props.startIcon ? 0.75 : 0,
        paddingRight: props.children ? 0.75 : 0,
        whiteSpace: 'nowrap',
        '&:hover': {
          backgroundColor: 'primary.main',
          cursor: 'pointer',
        },
        '&:disabled': {
          borderStyle: 'none',
          boxShadow: 2,
          backgroundColor: 'action.disabledBackground',
          color: 'text.secondary',
        },
        ...props?.sxProps,
      }}
      startIcon={<CircleCheck aria-hidden size={controlSizes.icon} />}
      {...buttonProps}
    >
      {props.children}
    </StyledButton>
  );
}

export function ButtonMinorUi(props: BrandedButtonProps) {
  const { sxProps, tooltip, variant = 'outlined', ...buttonProps } = props;
  return (
    //button method to retrieve injected option OR default requires empty react element to wrap
    // eslint-disable-next-line react/jsx-no-useless-fragment
    <>
      {tooltip ? (
        <ButtonTooltip title={tooltip}>
          <span>
            <StyledButton
              data-testid={props?.id ?? 'minor-button'}
              role="button"
              type="button"
              variant={variant}
              sx={{
                color: 'primary.main',
                //Recent fix to make button fit child text
                minWidth: 'auto',
                whiteSpace: 'nowrap',
                px: !props.children ? 1 : props.startIcon ? undefined : 1.5,
                py: 0.75,
                height: 'auto',
                minHeight: formLayout.controlHeight,

                '&:hover': { boxShadow: 3 },
                '& .MuiButton-startIcon': {
                  marginRight: props?.children ? 0.75 : 0,
                  marginLeft: -0.25,
                },
                ...props?.sxProps,
              }}
              {...buttonProps}
            >
              {props.children}
            </StyledButton>
          </span>
        </ButtonTooltip>
      ) : (
        <StyledButton
          data-testid={props?.id ?? 'minor-button'}
          role="button"
          type="button"
          variant="outlined"
          sx={{
            color: 'primary.main',
            //Recent fix to make button fit child text
            minWidth: 'auto',
            whiteSpace: 'nowrap',
            paddingLeft: props?.startIcon ? 0.5 : 0.75,
            paddingRight: props.children ? 1 : 0.5,
            '&:hover': { boxShadow: 3 },
            ...props?.sxProps,
          }}
          {...buttonProps}
        >
          {props.children}
        </StyledButton>
      )}
    </>
  );
}

export function ButtonAlertUi({
  children,
  props = {},
  severity = 'info',
  sxProps = {},
}: {
  children?: any;
  props?: ButtonProps;
  severity?: string;
  sxProps?: any;
}) {
  const getButtonColor = (theme: any) => {
    switch (severity) {
      case 'info':
        return `${theme.palette.info.light}`;
      case 'warning':
        return `${theme.palette.warning.light}`;
      case 'error':
        return `${theme.palette.error.light}`;
      case 'success':
        return `${theme.palette.success.light}`;
      default:
        return `${theme.palette.info.light}`;
    }
  };

  return (
    <Button
      data-testid={props?.id ?? 'modal-main-button'}
      role="button"
      type="button"
      size="small"
      {...props} //order important
      sx={{
        backgroundColor: (theme: any) => getButtonColor(theme),
        color: (theme) => theme.palette.getContrastText(getButtonColor(theme)),
        margin: 0.75,
        ...sxProps,
        maxHeight: formLayout.shortControlHeight,
      }}
    >
      {children}
    </Button>
  );
}

/**
 * Branded Chip Button
 * @param {BrandedChipProps} props
 * @return {JSX.Element} React Component
 */
export function ButtonChipUi(props: BrandedChipProps) {
  return (
    <StyledChip
      data-testid={props?.id ?? 'chip-button'}
      role="button"
      variant="outlined"
      sx={{
        backgroundColor: (theme: any) => `${theme.nav.fill}`,
        '&:hover': {
          color: 'primary.light',
          borderColor: 'primary.light',
        },
        ...props?.sxprops,
      }}
      {...props}
    >
      {props.children}
    </StyledChip>
  );
}

export function ButtonLoadingUi(props: BrandedButtonProps) {
  return (
    <StyledLoadingButton
      data-testid={props?.id ?? 'loading-button'}
      type={props?.type || 'submit'}
      disableElevation
      variant="outlined"
      loading={true}
      loadingPosition="center"
      loadingIndicator={
        <Box //contains circular loader & Loading text
          sx={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <CircularProgress sx={{ color: 'text.primary' }} size={14} />
          <Typography
            sx={{
              color: 'text.primary',
              marginLeft: 0.5,
              fontSize: formLayout.captionSize,
              minWidth: formLayout.progressWidth,
              maxWidth: undefined,
            }}
            variant="button"
          >
            {props.loadingText || 'Loading'}
          </Typography>
        </Box>
      }
      sx={{
        boxShadow: 1,
        border: 1,
        borderColor: 'primary.main',
        backgroundColor: 'primary.dark',
        color: 'primary.contrastText',
        minHeight: formLayout.controlHeight,
        paddingLeft: props?.startIcon ? 1 : 1.5,
        paddingRight: 1.5,
        '&:hover': {
          border: 1,
          borderColor: 'primary.light',
          backgroundColor: 'primary.main',
          cursor: 'pointer',
        },
        '&:disabled': {
          boxShadow: 2,
          backgroundColor: 'action.disabledBackground',
          color: 'text.secondary',
        },
        // The loading text covers the label, so the label is hidden while loading.
        '&.MuiButton-loading': { color: 'transparent' },
        ...props.sxProps,
      }}
      startIcon={<CircleCheck aria-hidden size={controlSizes.icon} />}
      {...props}
    >
      {props.children}
    </StyledLoadingButton>
  );
}

export function ButtonSelectUi(props: BrandedButtonProps) {
  const { sxProps, ...buttonProps } = props;

  return (
    <StyledButton
      data-testid={props?.id ?? 'main-button'}
      role="button"
      type="button"
      variant="contained"
      sx={{
        borderStyle: 'solid',
        borderWidth: 1,
        borderColor: 'primary.light',
        backgroundColor: 'primary.dark',
        color: 'primary.contrastText',
        minWidth: 'auto',
        height: formLayout.selectHeight,
        paddingLeft: 0.75,
        paddingRight: 0.75,
        marginTop: 1,
        whiteSpace: 'nowrap',
        '&:hover': {
          backgroundColor: 'primary.main',
          cursor: 'pointer',
        },
        '&:disabled': {
          boxShadow: 2,
          backgroundColor: 'action.disabledBackground',
          color: 'text.secondary',
        },
        ...props?.sxProps,
      }}
      startIcon={<MousePointerClick aria-hidden size={controlSizes.icon} />}
      {...buttonProps}
    />
  );
}

// The copy icon takes the colour of the text around it, because it also sits in
// tooltips, where the usual icon button colour is the colour of the surface. The
// hover sets both colours, because a theme may leave the hovered button clear.
const copyButtonColours = {
  color: 'inherit',
  '&:hover': { color: 'text.primary', backgroundColor: 'background.paper' },
};

/**
 * Icon button to copy given text to the clipboard
 * @param {string} [iconColor] Colour of the icon, by default that of the text around it
 * @param {string} [id] Optional id for button
 * @param {string} [name='button-copy'] name for button
 * @param {string} text Actual text to be copied to clipboard
 * @param {strimg} [tooltip] Optional tooltip to display for button
 * @param {*} [sxProps] Style properties to apply to button
 * @return {JSX.Element} Rendered button
 */
export function ButtonCopyText({
  iconColor,
  iconSize = 'small',
  id = '',
  label,
  name = 'button-copy',
  text,
  tooltip = '',
  sxProps = {},
}: {
  iconColor?: string;
  iconSize?: string;
  id?: string;
  label?: JSX.Element | string;
  name?: string;
  props?: IconButtonProps;
  sxProps?: any;
  text: string;
  tooltip?: string;
}) {
  return (
    <ButtonIcon
      id={id}
      name={name}
      tooltip={tooltip}
      sxProps={iconColor ? sxProps : { ...copyButtonColours, ...sxProps }}
      props={{
        onClick: (event) => {
          event.stopPropagation();
          copyTextToClipboard(text);
        },
      }}
    >
      <>
        {label}
        <Copy
          data-testid="ContentCopyIcon"
          aria-hidden
          size={
            iconSize === 'small' ? controlSizes.smallIcon : controlSizes.icon
          }
          color={iconColor ?? 'currentColor'}
        />
      </>
    </ButtonIcon>
  );
}

//For buttons next to Form Headers
//because the buttoninfofield is not working correctly
export const ButtonInfoFormHeaderLayout = {
  margin: `0 ${productTokens.space.small}px`,
};

export const ButtonInfoGridItemLayout = {
  display: 'flex',
  alignItems: 'center',
  maxHeight: formLayout.selectHeight,
};

export function ButtonIcon({
  id = '',
  name = 'button-icon-default',
  tooltip = '',
  tooltipProps = {},
  props = {},
  sxProps = {},
  children,
}: {
  id?: string;
  name?: string;
  props?: IconButtonProps;
  sxProps?: any;
  tooltip?: string;
  tooltipProps?: Partial<TooltipProps>;
  children: JSX.Element;
}) {
  return (
    //button method to retrieve injected option OR default requires empty react element to wrap
    // eslint-disable-next-line react/jsx-no-useless-fragment
    <>
      {tooltip ? (
        <ButtonTooltip
          id={id ?? name}
          title={tooltip}
          tooltipProps={tooltipProps}
        >
          <StyledIconButton
            aria-label={id ?? name}
            data-testid={id ?? name}
            name={name}
            role="button"
            sx={{ ...sxProps }}
            {...props}
          >
            {children}
          </StyledIconButton>
        </ButtonTooltip>
      ) : (
        <StyledIconButton aria-label={name} sx={{ ...sxProps }} {...props}>
          {children}
        </StyledIconButton>
      )}
    </>
  );
}

export function ButtonTooltip({
  id = 'tooltip',
  tooltipProps = {},
  title = '',
  children,
}: {
  id?: string;
  title?: string;
  tooltipProps?: Partial<TooltipProps>;
  children: JSX.Element;
}) {
  return (
    <Tooltip
      key={id}
      arrow
      enterDelay={500}
      enterNextDelay={500}
      // maintain any \n in tooltip by having the span
      title={<span style={{ whiteSpace: 'pre-line' }}>{title}</span>}
      PopperProps={{ style: { zIndex: 99999 } }} // ON TOP even when on context menu
      {...tooltipProps}
    >
      {/* span included here so that we can see the tooltip even if button is disabled */}
      <span>{children}</span>
    </Tooltip>
  );
}

/**
 * Provides wrapper for menu of desired options
 * @param {any} [optionButton] Button to display for launching menu instead of vertical ... icon
 * @param {string} [id] Id for ButtonOptions
 * @param {string} [tooltip] The tooltip to display for button
 * @param {string[]} [menuOptions] The options for the menu
 * @param {boolean} [closeOnClick=false] Whether to close menu on any click
 * @param {boolean} [disabled] Whether to disable the button which brings up menu
 * @param {(optionIndex: number) => void} onOptionSelect Function to call when an option is selected
 * @param {() => void} onTrigger Function called when menu to opened
 * @returns {React.ReactElement}
 */
export function ButtonOptions({
  children,
  optionButton,
  id = 'options',
  tooltip = '',
  menuOptions = [],
  closeOnClick = false,
  disabled = false,
  onOptionSelect,
  onTrigger,
}: {
  children?: JSX.Element;
  optionButton?: any;
  id?: string;
  tooltip?: string;
  menuOptions?: string[];
  closeOnClick?: boolean;
  disabled?: boolean;
  onOptionSelect?: (optionIndex: number) => void;
  onTrigger?: (event?: any) => void;
}) {
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (onTrigger) {
      onTrigger(event);
    }
    event.stopPropagation();
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const defaultOptionButton = (onHandleClick: any, aTooltip: string) => (
    <ButtonIcon
      id={id}
      tooltip={aTooltip}
      props={{
        onClick: onHandleClick,
        disabled: disabled,
      }}
    >
      <Ellipsis aria-hidden size={controlSizes.icon} />
    </ButtonIcon>
  );

  const styledOptionButton = () => {
    return optionButton
      ? optionButton(handleClick, tooltip)
      : defaultOptionButton(handleClick, tooltip);
  };

  const open = Boolean(anchorEl);

  return (
    <>
      {styledOptionButton()}
      {menuOptions && (
        <Menu
          MenuListProps={{
            'aria-labelledby': 'options-button',
          }}
          open={open}
          anchorEl={anchorEl}
          onClose={handleClose}
          onClick={(event) => {
            //  CCUI-1234 - close when item clicked as well but don't propagate further
            if (closeOnClick) {
              event.stopPropagation();
              handleClose();
            }
          }}
          sx={{ zIndex: 9999 }}
        >
          {menuOptions.map((option: string, index: number) => (
            <MenuItem
              key={'option-' + index}
              data-testid={id + '-option-' + index}
            >
              {option}
            </MenuItem>
          ))}
        </Menu>
      )}
      {children && open && (
        <Menu
          MenuListProps={{
            'aria-labelledby': 'options-button',
            sx: {
              bgcolor: 'transparent',
              height: 'auto',
              padding: 0,
              margin: 0,
            },
          }}
          open={open}
          anchorEl={anchorEl}
          onClose={handleClose}
          onClick={(event) => {
            //  CCUI-1234 - close when item clicked as well but don't propagate further
            if (closeOnClick) {
              event.stopPropagation();
              handleClose();
            }
          }}
          sx={{ zIndex: 9999 }}
        >
          {children}
        </Menu>
      )}
    </>
  );
}
