/*
 *   Copyright (c) 2023 - 2024 By Light Professional IT Services LLC
 *   All rights reserved.
 */
/* eslint-disable react/jsx-no-useless-fragment */
import { formLayout } from '../styles/theme/forms';
import { useState } from 'react';
import { Control, Controller } from 'react-hook-form';

/* MUI */
import FormControl from '@mui/material/FormControl';
import TextField, { TextFieldProps } from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';

/*Icons */
import { Eye, EyeOff } from 'lucide-react';
import { controlSizes } from '../styles/theme/controls';

import { fieldMarginTop } from '../styles/muiTheme';
import { ButtonIcon, ButtonInfoField } from '../utility/buttons';

type tFormControlPasswordProps = {
  control?: Control;
  disabled?: boolean;
  error?: boolean;
  helperText?: string;
  hidden?: boolean;
  infoText?: string | null;
  props?: TextFieldProps;
  onTogglePassword?: boolean;
  onClear?: (fieldName: string) => void;
  readOnly?: boolean;
  required?: boolean;
  label?: string;
  name: string;
  minRows?: number;
  maxRows?: number;
  placeholder?: string;
};

export function FormControlPassword({
  control,
  disabled = false,
  error = false,
  helperText = '',
  hidden = false,
  infoText = null,
  props = {},
  onClear,
  onTogglePassword = true,
  readOnly = false,
  label = 'Password',
  name,
  placeholder = '',
  required = false,
}: tFormControlPasswordProps) {
  const [isPassword, setIsPassword] = useState(true);
  const handleTogglePassword = () => {
    setIsPassword(!isPassword);
  };

  const togglePasswordButton = onTogglePassword ? (
    // The button stands at the end of the field, so that a hint has the room.
    <InputAdornment position="end" sx={{ marginLeft: 0 }}>
      <ButtonIcon
        id="button-toggle-password"
        props={{
          name: 'Toggle Password',
          edge: 'end',
          onClick: (event) => {
            event.stopPropagation();
            handleTogglePassword();
          },
        }}
        tooltip={isPassword ? 'Show ' + label : 'Hide ' + label}
      >
        <>
          {isPassword && <Eye aria-hidden size={controlSizes.icon} />}
          {!isPassword && <EyeOff aria-hidden size={controlSizes.icon} />}
        </>
      </ButtonIcon>
    </InputAdornment>
  ) : null;

  return (
    <FormControl
      error={error}
      style={{ width: hidden ? 0 : '100%', height: '100%' }}
    >
      <Controller
        key={name} // this makes controller re-render if now pointing to different form field (name changed)
        name={name}
        control={control}
        render={({ field }) => (
          <>
            {!hidden && (
              <div className="content-row">
                <TextField
                  {...props}
                  data-testid={field.name}
                  aria-label={label}
                  label={label}
                  name={field.name}
                  inputRef={field.ref}
                  required={required}
                  type={isPassword ? 'password' : 'text'}
                  value={field.value ?? ''}
                  autoComplete="current-password"
                  error={error}
                  helperText={helperText}
                  margin="dense"
                  variant="outlined"
                  size="small"
                  spellCheck={false}
                  placeholder={placeholder}
                  sx={{
                    width: '100%',
                    borderRadius: formLayout.fieldRadius,
                    marginTop: fieldMarginTop,
                  }}
                  InputProps={{
                    endAdornment: togglePasswordButton,
                    sx: {
                      backgroundColor:
                        props.disabled || readOnly
                          ? 'background.default'
                          : 'background.paper',
                      color: props.disabled ? 'text.disabled' : 'text.primary',
                    },
                    inputProps: {
                      'data-testid': 'field-' + field.name,
                      disabled: disabled,
                      readOnly: readOnly,
                    },
                  }}
                  InputLabelProps={{ shrink: true }} // always put label above box even if empty
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />

                {infoText && (
                  <ButtonInfoField fieldLabel={label} message={infoText} />
                )}
              </div>
            )}
          </>
        )}
      />
    </FormControl>
  );
}

export default FormControlPassword;
