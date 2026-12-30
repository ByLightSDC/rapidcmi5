/* MUI */
import { fieldFrame, formLayout } from '../styles/theme/forms';
import TextField, { TextFieldProps } from '@mui/material/TextField';
import { X } from 'lucide-react';
import { controlSizes } from '../styles/theme/controls';
import InputAdornment from '@mui/material/InputAdornment';
import { fieldMarginTop } from '../styles/muiTheme';
import { ButtonIcon, ButtonInfoField } from '../utility/buttons';

export function ReadOnlyTextField({
  children,
  fieldInfo = '',
  fieldName = '',
  fieldValue = '',
  fieldLabel = '',
  onClear,
  props = {},
  sxProps = { marginTop: fieldMarginTop },
  sxInputProps = {},
}: {
  children?: JSX.Element | null;
  fieldInfo?: string | JSX.Element;
  fieldLabel?: string;
  fieldName?: string;
  fieldValue?: string;
  onClear?: (fieldName: string) => void;
  props?: TextFieldProps;
  sxProps?: any;
  sxInputProps?: any;
}) {
  const isDisabled = Object.prototype.hasOwnProperty.call(props, 'disabled')
    ? props['disabled']
    : true;
  const error = Object.prototype.hasOwnProperty.call(props, 'error')
    ? props['error']
    : false;
  const helperText = Object.prototype.hasOwnProperty.call(props, 'helperText')
    ? props['helperText']
    : '';

  const clearButton =
    !isDisabled && onClear ? (
      <InputAdornment position="end">
        <ButtonIcon
          props={{
            name: 'Clear',
            onClick: (event) => {
              event.stopPropagation();
              if (!props.disabled && onClear) {
                onClear(fieldName);
              }
            },
          }}
          tooltip="Clear"
          sxProps={{ marginLeft: 0, marginRight: 0, ...sxProps }}
        >
          <X aria-hidden size={controlSizes.icon} color="var(--rc-link)" />
        </ButtonIcon>
      </InputAdornment>
    ) : null;

  return (
    <div style={{ display: 'flex', width: '100%' }}>
      {/* keeps the info text on same line as text field */}
      <TextField
        {...props}
        sx={{
          borderRadius: formLayout.fieldRadius,
          '& .MuiOutlinedInput-root.Mui-disabled': {
            '& > fieldset': {
              borderStyle: 'solid',
              borderWidth: 1,
              borderColor: 'divider',
            },
          },
          ...fieldFrame,
          ...sxProps,
          marginBottom: 1,
        }}
        data-testid={fieldName}
        name={fieldName}
        label={fieldLabel}
        value={fieldValue}
        error={error}
        helperText={helperText}
        InputLabelProps={{ shrink: true }}
        margin="none" //this works
        variant="outlined"
        size="small"
        InputProps={{
          endAdornment: fieldValue ? clearButton : null,
          sx: {
            backgroundColor: props.disabled
              ? 'background.default'
              : 'background.paper',
            color: props.disabled ? 'text.disabled' : 'text.primary',
            ...sxInputProps,
          },
          disabled: isDisabled,
          readOnly: true,
          inputProps: {
            'data-testid': 'field-' + fieldName,
            tabIndex: -1,
          },
        }}
      />
      {fieldInfo && (
        <ButtonInfoField fieldLabel={fieldLabel} message={fieldInfo} />
      )}
    </div>
  );
}

export default ReadOnlyTextField;
