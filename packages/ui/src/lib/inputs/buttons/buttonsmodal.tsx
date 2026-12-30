/*
 *   Copyright (c) 2023 - 2024 By Light Professional IT Services LLC
 *   All rights reserved.
 */
import Button, { ButtonProps } from '@mui/material/Button';

import { styled } from '@mui/material/styles';
import { Check } from 'lucide-react';
import { controlSizes } from '../../styles/theme/controls';
import { dialogLayout } from '../../styles/theme/workspace';
import { productTokens } from '../../styles/theme/tokens';

const DialogButton = styled(Button)(({ theme }) => ({
  minHeight: controlSizes.target,
  minWidth: 0,
  paddingInline: dialogLayout.buttonInset,
  fontSize: controlSizes.actionText,
  borderRadius: productTokens.radius.control,
  '&.MuiButton-text': { color: theme.palette.text.primary },
  '&.Mui-disabled:not(.MuiButton-loading)': {
    color: theme.palette.text.secondary,
    backgroundColor: theme.palette.action.disabledBackground,
  },
  '@media (pointer: coarse)': { minHeight: controlSizes.touch },
}));

export function ButtonModalMainUi(props: ButtonProps) {
  return (
    <DialogButton
      data-testid={props.id ?? 'modal-main-button'}
      type="button"
      variant="contained"
      disableElevation
      startIcon={<Check size={controlSizes.smallIcon} />}
      {...props}
    />
  );
}

export function ButtonModalMinorUi(props: ButtonProps) {
  return (
    <DialogButton
      data-testid={props.id ?? 'modal-minor-button'}
      type="button"
      variant="outlined"
      {...props}
    />
  );
}

export function ButtonModalCancelUi(props: ButtonProps) {
  return (
    <DialogButton
      data-testid={props.id ?? 'modal-minor-button'}
      type="button"
      variant="text"
      // Blur validation can move Cancel before the pointer is released.
      onMouseDown={(event) => event.preventDefault()}
      {...props}
    />
  );
}
