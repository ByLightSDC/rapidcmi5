/*
 *   Copyright (c) 2023 - 2024 By Light Professional IT Services LLC
 *   All rights reserved.
 */
/* eslint-disable react/jsx-no-useless-fragment */
import { formLayout } from '../styles/theme/forms';
import { Control, Controller } from 'react-hook-form';

/* MUI */
import FormControl from '@mui/material/FormControl';
import TextField from '@mui/material/TextField';
import { X } from 'lucide-react';
import { controlSizes } from '../styles/theme/controls';
import InputAdornment from '@mui/material/InputAdornment';
import { fieldMarginTop } from '../styles/muiTheme';
import ReadOnlyTextField from './ReadOnlyTextField';
import { ButtonIcon, ButtonInfoField } from '../utility/buttons';

export type tFormControlTextFieldProps = {
  submitOnEnter?: boolean;
  autoComplete?: string;
  control?: Control;
  disabled?: boolean;
  error?: boolean;
  helperText?: string;
  hidden?: boolean;
  infoText?: string | JSX.Element | null;
  onBlur?: () => void;
  onChange?: (value: any) => void; //function to call for special handling of change - should setValue on the field
  onClear?: (fieldName: string) => void;
  readOnly?: boolean;
  label?: string;
  name: string;
  required?: boolean;
  fullWidth?: boolean;
  minRows?: number;
  maxRows?: number;
  multiline?: boolean;
  placeholder?: string;
  /** Enter submits the form, which a form that saves by itself must not do. */
  sxProps?: any;
};

export function FormControlTextField({
  submitOnEnter = false,
  autoComplete = 'off',
  control,
  disabled = true,
  error = false,
  helperText = '',
  hidden = false,
  infoText = null,
  onBlur,
  onChange,
  onClear,
  readOnly = false,
  label = '',
  name,
  required = false,
  fullWidth = true,
  multiline = label === 'Description' ? true : false,
  minRows = 1,
  maxRows, // if NOT passed, it is "unlimited"
  placeholder = '',
  sxProps = { marginTop: fieldMarginTop },
}: tFormControlTextFieldProps) {
  const clearButton = onClear ? (
    <InputAdornment position="end">
      <ButtonIcon
        name="Clear"
        props={{
          name: 'Clear',
          onClick: (event) => {
            event.stopPropagation();
            if (!readOnly && onClear) {
              onClear(name);
            }
          },
        }}
        tooltip="Clear"
        sxProps={{ marginLeft: 0, marginRight: 0 }}
      >
        <X aria-hidden size={controlSizes.icon} color="var(--rc-link)" />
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
                {!readOnly ? (
                  <TextField
                    autoComplete={autoComplete}
                    sx={{
                      borderRadius: formLayout.fieldRadius,
                      ...sxProps,
                    }}
                    InputLabelProps={{ shrink: true }} // always put label above box even if empty
                    InputProps={{
                      endAdornment: field.value ? clearButton : null,
                      sx: {
                        backgroundColor: 'background.paper',
                      },
                      inputProps: {
                        'data-testid': 'field-' + field.name,
                      },
                    }}
                    data-testid={field.name}
                    aria-label={label}
                    label={label}
                    name={field.name}
                    inputRef={field.ref}
                    value={field.value ?? ''}
                    required={required}
                    error={error}
                    helperText={helperText}
                    margin="dense"
                    variant="outlined"
                    fullWidth={fullWidth}
                    size="small"
                    spellCheck={false}
                    multiline={multiline}
                    minRows={minRows}
                    maxRows={maxRows}
                    placeholder={placeholder}
                    onBlur={() => {
                      if (onBlur) {
                        onBlur();
                      }
                      field.onBlur();
                    }}
                    onChange={(event) => {
                      if (onChange) {
                        onChange(event.target.value);
                      } else {
                        field.onChange(event);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (
                        !multiline &&
                        !submitOnEnter &&
                        event.code === 'Enter'
                      ) {
                        // prevent enter from causing submit of form...
                        event.preventDefault();
                      }
                    }}
                  />
                ) : (
                  <ReadOnlyTextField
                    //REF fieldInfo={infoText ?? ''}
                    fieldName={field.name}
                    fieldLabel={label}
                    fieldValue={field.value ?? ''}
                    props={{
                      disabled: disabled,
                      fullWidth: fullWidth,
                      multiline: multiline,
                      placeholder: placeholder,
                      required: required,
                      error: error,
                      helperText: helperText,
                    }}
                    sxProps={sxProps}
                  />
                )}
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

export default FormControlTextField;
