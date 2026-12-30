/* MUI */
import Alert, { AlertColor } from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Dialog, { DialogProps } from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';

import { styled, type SxProps, type Theme } from '@mui/material/styles';
import {
  Camera,
  Check,
  Download,
  OctagonX,
  Pause,
  Play,
  Plus,
  Rocket,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
} from '../inputs/buttons/buttonsmodal';
import { ToolButton } from '../inputs/buttons/ToolButton';
import { stackedField, stackedHelpRow } from '../styles/theme/forms';
import { fieldLayout } from '../styles/theme/workspace';
import { controlSizes } from '../styles/theme/controls';
import { productTokens } from '../styles/theme/tokens';
import { dialogLayout as layout } from '../styles/theme/workspace';
import { Fragment, useLayoutEffect, useState, type ReactNode } from 'react';
import { useOpenDialog } from './openDialogs';

const icons = new Map([
  ['delete', Trash2],
  ['remove', Trash2],
  ['apply', Check],
  ['deploy', Rocket],
  ['discard', Undo2],
  ['download', Download],
  ['export', Upload],
  ['insert', Plus],
  ['restore', RotateCcw],
  ['pause', Pause],
  ['resume', Check],
  ['save', Check],
  ['start', Play],
  ['snapshot', Camera],
  ['stop', OctagonX],
]);

const Frame = styled(Dialog)(({ theme }) => ({
  '& .MuiBackdrop-root': { backgroundColor: layout.backdrop },
  '& .MuiDialog-paper': {
    minWidth: 0,
    borderRadius: productTokens.radius.panel,
    backgroundColor: 'var(--rc-field)',
    backgroundImage: 'none',
    border: 'solid',
    borderWidth: layout.border,
    borderColor: theme.palette.divider,
    boxShadow: 'var(--rc-popup-shadow)',
    margin: productTokens.space.small,
    maxHeight: `calc(100% - ${2 * productTokens.space.small}px)`,
  },
  '& .MuiDialog-paperWidthXs, &[data-compact=true] .MuiDialog-paper': {
    width: '100%',
    maxWidth: layout.compact,
  },
  '& .contentBox': {
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    height: '100%',
    overflow: 'hidden',
  },
  '& .MuiDialogTitle-root': {
    padding: 0,
    flex: 1,
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontFamily: productTokens.font.heading,
    fontWeight: productTokens.font.headingWeight,
    fontSize: layout.title,
    lineHeight: layout.leading,
    letterSpacing: layout.tracking,
  },
  '& .MuiDialogContentText-root': {
    whiteSpace: 'pre-wrap',
    '& > div:last-child': { marginBlockStart: fieldLayout.labelGap },
  },
  '& .MuiDialogActions-root': {
    flexWrap: 'wrap',
    gap: productTokens.space.small,
    padding: productTokens.space.page,
    paddingTop: productTokens.space.panel,
  },
}));

const Content = styled(DialogContent)(({ theme }) => ({
  '& .MuiTextField-root:has(> .MuiInputLabel-root)': stackedField(theme),
  '& .content-row:has([data-field-help]):has(.MuiInputLabel-root)':
    stackedHelpRow,
  '& > .MuiDialogContentText-root, & .MuiFormControlLabel-label': {
    fontSize: fieldLayout.text,
  },
  display: 'flex',
  flexDirection: 'column',
  overflowX: 'hidden',
  overflowY: 'auto',
  padding: 0,
  '&[data-inset=true]': {
    paddingInline: 'var(--rc-page-pad)',
    paddingTop: 2 * productTokens.focusWidth,
  },
  '&[data-inset=false] .MuiDialogContentText-root': {
    paddingInline: productTokens.space.page,
  },
  '&[data-inset=true] .no-paper-form': {
    margin: 0,
    padding: 0,
    '& .button-container-right:not(:empty)': {
      paddingBottom: 'var(--rc-page-pad)',
    },
    minWidth: 0,
    '--rc-form-min-height': '0',
    '& .form-fields-container': { overflow: 'visible' },
    '& .form': { overflow: 'visible' },
    overflow: 'visible',
  },
  margin: 0,
}));

const TitleRow = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: productTokens.space.small,
  padding: productTokens.space.page,
  paddingBottom: productTokens.space.row,
});

interface ModalDialogProps {
  dialogProps: DialogProps;
  dialogContentProps?: { sx?: SxProps<Theme> };
  compact?: boolean;
  inset?: boolean;
  hideCloseButton?: boolean;
  onDismiss?: () => void;
  onEscape?: () => void;
  alertMessage?: string | JSX.Element;
  alertTitle?: string;
  alertSeverity?: AlertColor;
  buttons?: string[];
  actionStart?: ReactNode;
  children?: JSX.Element;

  disableSubmit?: boolean;
  disableButtons?: boolean;
  disabledButtons?: string[];
  isLoading?: boolean;
  maxWidth?: DialogProps['maxWidth'];
  message?: string | JSX.Element;
  shouldBlockInteraction?: boolean;
  shouldClickAway?: boolean;
  specialCancelLayout?: string;
  sxProps?: SxProps<Theme>;
  testId?: string;

  title?: string | JSX.Element;
  titleSeverity?: AlertColor;
  handleAction?: (index: number) => void;
}

function chain<Args extends unknown[]>(
  ...callbacks: (((...args: Args) => void) | undefined)[]
) {
  if (!callbacks.some(Boolean)) return undefined;
  return (...args: Args) => {
    for (const callback of callbacks) callback?.(...args);
  };
}

function focusField(container: HTMLElement) {
  if (document.activeElement !== container) return;
  const requested = container.querySelector<HTMLElement>(
    '[data-dialog-focus=true]:is(button,input,textarea):enabled, [data-dialog-focus=true] :is(input,textarea):enabled',
  );
  const field =
    requested ??
    container.querySelector<HTMLElement>(
      [
        '[data-inset=true] .no-paper-form [role=combobox]:not([aria-disabled=true])',
        '[data-inset=true] .no-paper-form input:enabled:not([type=hidden]):not([type=file]):not([tabindex="-1"])',
        '[data-inset=true] .no-paper-form textarea:enabled',
      ].join(','),
    );
  field?.focus();
}

// An embedded form can replace Cancel with Close or disable it as it submits.
function useFormDismissal() {
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [target, setTarget] = useState<HTMLButtonElement | null>(null);
  const [disabled, setDisabled] = useState(false);

  useLayoutEffect(() => {
    if (!content) return;
    const update = () => {
      const button = content.querySelector<HTMLButtonElement>(
        'button[data-dialog-cancel]',
      );
      setTarget(button);
      setDisabled(Boolean(button?.disabled));
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(content, {
      childList: true,
      subtree: true,
      attributeFilter: ['disabled', 'data-dialog-cancel'],
    });
    return () => observer.disconnect();
  }, [content]);

  return { setContent, target: content ? target : null, disabled };
}

export function ModalDialog(props: ModalDialogProps) {
  const {
    title = '',
    titleSeverity,
    compact,
    inset = true,
    hideCloseButton = false,
    onDismiss,
    onEscape = onDismiss,
    maxWidth = 'sm',
    children,
    message,
    alertTitle = '',
    alertMessage,
    alertSeverity = 'error',
    buttons = ['Ok'],
    actionStart,
    dialogProps,
    dialogContentProps,
    disableSubmit = false,
    disableButtons = false,
    disabledButtons = [],
    isLoading = false,
    shouldBlockInteraction = true,
    shouldClickAway = false,
    specialCancelLayout,
    sxProps = {},
    testId = 'dialog',
    handleAction,
  } = props;

  const form = useFormDismissal();
  const usesForm = !buttons.length && !onEscape && !dialogProps.onClose;
  useOpenDialog(dialogProps.open);

  const handleClick = (index = -1) => {
    if (handleAction) {
      handleAction(index);
    }
  };

  const cancelIndex = buttons.indexOf('Cancel');
  const cancelDisabled =
    cancelIndex === buttons.length - 1 && cancelIndex >= 0
      ? disableSubmit
      : disabledButtons.includes('Cancel');
  const cancel =
    onEscape ??
    (usesForm && form.target
      ? () => form.target?.click()
      : cancelIndex >= 0 && handleAction
        ? () => handleAction(cancelIndex)
        : undefined);
  const closeDisabled =
    disableButtons || isLoading || (usesForm ? form.disabled : cancelDisabled);
  const close =
    onDismiss ??
    (dialogProps.onClose
      ? (event: React.MouseEvent) =>
          dialogProps.onClose?.(event, 'escapeKeyDown')
      : cancel);

  return (
    <Frame
      data-compact={compact}
      data-testid={testId}
      maxWidth={maxWidth}
      onClose={(_, reason) => {
        if (reason === 'escapeKeyDown' && !closeDisabled) cancel?.();
      }}
      {...dialogProps}
      slotProps={{
        ...dialogProps.slotProps,
        transition: (ownerState) => {
          const legacy = dialogProps.TransitionProps;
          const transition = dialogProps.slotProps?.transition;
          const slot: DialogProps['TransitionProps'] =
            typeof transition === 'function'
              ? transition(ownerState)
              : transition;
          return {
            ...legacy,
            ...slot,
            onEnter: chain(legacy?.onEnter, slot?.onEnter),
            onEntering: chain(legacy?.onEntering, slot?.onEntering),
            onEntered: chain(legacy?.onEntered, slot?.onEntered, focusField),
            onExit: chain(legacy?.onExit, slot?.onExit),
            onExiting: chain(legacy?.onExiting, slot?.onExiting),
            onExited: chain(legacy?.onExited, slot?.onExited),
            addEndListener: chain(legacy?.addEndListener, slot?.addEndListener),
          };
        },
      }}
      onClick={(event) => {
        dialogProps.onClick?.(event);
        event.stopPropagation();
        if (shouldClickAway) {
          handleClick();
        }
      }}
    >
      <Box
        className="contentBox"
        onClick={(event) => {
          if (shouldBlockInteraction) {
            event.stopPropagation();
          }
        }}
        onMouseDown={(event) => {
          if (shouldBlockInteraction) {
            event.stopPropagation();
          }
        }}
        onMouseUp={(event) => {
          if (shouldBlockInteraction) {
            event.stopPropagation();
          }
        }}
        {...dialogContentProps}
      >
        {(title || (close && !hideCloseButton)) && (
          <TitleRow>
            {titleSeverity === 'warning' && (
              <TriangleAlert
                color="var(--rc-warning)"
                size={controlSizes.icon}
                aria-hidden="true"
              />
            )}
            <DialogTitle>{title}</DialogTitle>
            {close && !hideCloseButton && (
              <ToolButton
                Icon={X}
                label={
                  buttons.includes('Close') ||
                  (usesForm &&
                    form.target?.getAttribute('data-dialog-cancel') ===
                      'close') ||
                  (!buttons.length && dialogProps.onClose && !onDismiss)
                    ? 'Close dialog'
                    : 'Close'
                }
                // Blur validation can move the button before the pointer is released.
                onMouseDown={(event) => event.preventDefault()}
                onClick={close}
                disabled={closeDisabled}
              />
            )}
          </TitleRow>
        )}
        <Content
          ref={usesForm ? form.setContent : undefined}
          data-inset={inset}
          sx={sxProps}
        >
          {message && (
            <DialogContentText component="div">{message}</DialogContentText>
          )}
          {children ?? dialogProps.children}
          {alertMessage && (
            <Box sx={{ mt: 2, px: inset ? 0 : 'var(--rc-page-pad)' }}>
              <Alert severity={alertSeverity}>
                {alertTitle && <AlertTitle>{alertTitle}</AlertTitle>}
                {alertMessage}
              </Alert>
            </Box>
          )}
        </Content>
        {buttons && buttons.length > 0 && (
          <DialogActions disableSpacing>
            {actionStart}
            {buttons?.map((button: string, index: number) => {
              const Icon = icons.get(button.toLowerCase());
              const buttonIcon = Icon && (
                <Icon size={controlSizes.smallIcon} aria-hidden="true" />
              );

              if (index === buttons.length - 1) {
                return (
                  <ButtonModalMainUi
                    data-testid="loading-button"
                    key={'button_' + index}
                    startIcon={buttonIcon}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleClick(index);
                    }}
                    disabled={disableSubmit || disableButtons}
                    loading={isLoading}
                    type="button"
                  >
                    {button}
                  </ButtonModalMainUi>
                );
              }

              return (
                <Fragment key={`button_${index}`}>
                  <ButtonModalCancelUi
                    startIcon={buttonIcon}
                    disabled={
                      disableButtons || disabledButtons.includes(button)
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      handleClick(index);
                    }}
                  >
                    {button}
                  </ButtonModalCancelUi>
                  {specialCancelLayout && index === 0 && (
                    <Box sx={{ width: specialCancelLayout }} />
                  )}
                </Fragment>
              );
            })}
          </DialogActions>
        )}
      </Box>
    </Frame>
  );
}

export default ModalDialog;
