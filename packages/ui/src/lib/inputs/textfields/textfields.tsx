import { useEffect, useState } from 'react';

/* MUI */
import TextField, { StandardTextFieldProps } from '@mui/material/TextField';
import { InputAdornment, styled } from '@mui/material';
import { X } from 'lucide-react';
import { ToolButton } from '../buttons/ToolButton';
import { ButtonInfoField } from '../../utility/buttons';
import { fieldLayout } from '../../styles/theme/workspace';
import { productTokens } from '../../styles/theme/tokens';

const Field = styled(TextField)(({ theme }) => ({
  '&[data-stacked=true]': {
    margin: 0,
    '& .MuiInputLabel-root': {
      position: 'static',
      transform: 'none',
      maxWidth: '100%',
      whiteSpace: 'normal',
      marginBottom: fieldLayout.labelGap,
      color: theme.palette.text.primary,
      fontSize: productTokens.font.size.tip,
      fontWeight: productTokens.font.headingWeight,
      '&.Mui-error': { color: theme.palette.error.main },
      '& span[data-optional]': {
        marginInlineStart: productTokens.space.small,
        fontWeight: fieldLayout.hintWeight,
        color: theme.palette.text.secondary,
      },
    },
    '& .MuiOutlinedInput-root': {
      fontSize: fieldLayout.text,
      minHeight: fieldLayout.height,
      color: productTokens.surface[theme.palette.mode].heading,
      borderRadius: productTokens.radius.control,
    },
    '& input': { paddingInline: fieldLayout.insetInline },
    '& input::-webkit-input-placeholder, & input::-moz-placeholder': {
      color: theme.palette.text.secondary,
      opacity: 1,
    },
    '& .MuiFormHelperText-root': { marginInline: 0 },
  },
}));

const leadingZeroRegex = /^([0][0-9]+)$|^([-][0][0-9]+)$/; // don't allow -0n or 0n at beginning

/**
 * @interface BrandedTextfieldProps
 * @property {string} [id] The field generates its own id unless this is set.
 * @property {string} [defaultValue] Default value
 * @property {string} [infoText] Helper text for field
 * @property {boolean} [isFullWidth] Whether component should stretch to fit parent width
 * @property {string} [label] Label to display above field
 * @property {string} [placeholder] Placeholder text to display when no value is specified
 * @property {boolean} [allowNumberExponent=false] Allow textField with type "number" entry to use scientific notation (ex. 1e10)
 * @property {boolean} [forceNumberAsInteger=true] Force textField with type "number" entry to be an integer (no decimal)
 * @property {*} [sxProps] sx props passed to MUI Textfield
 * @property {*} [sxInputProps] sx props passed to internal input field
 * @property {(val?: any) => void} [onChange] Callback for text change
 * @property {(val?: any) => void} [onEnter] Callback for enter pressed
 */
interface BrandedTextfieldProps extends StandardTextFieldProps {
  id?: string;
  defaultValue?: string;
  infoText?: string | null;
  isClearable?: boolean;
  isFullWidth?: boolean;
  stacked?: boolean;
  optional?: boolean;
  label?: string;
  placeholder?: string;
  allowNumberExponent?: boolean;
  forceNumberAsInteger?: boolean;
  sxProps?: any;
  sxInputProps?: any;
  onChange?: (val?: any) => void;
  onEnter?: (val?: any) => void;
}

export function TextFieldMainUi(props: BrandedTextfieldProps) {
  const {
    defaultValue = '',
    id,
    inputRef,
    isClearable = true,
    isFullWidth = false,
    stacked = false,
    optional = false,
    infoText = null,
    label,
    placeholder,
    allowNumberExponent = false,
    forceNumberAsInteger = true,
    sxProps,
    sxInputProps,
    onChange,
    onEnter,
    ...textFieldProps
  } = props;

  const [textValue, setTextValue] = useState(defaultValue);

  useEffect(() => {
    setTextValue(defaultValue);
  }, [defaultValue]);

  const clearButton = isClearable ? (
    <InputAdornment position="end">
      <ToolButton
        Icon={X}
        label="Clear"
        name="Clear"
        disabled={
          textFieldProps.disabled || textFieldProps.InputProps?.readOnly
        }
        onClick={(event) => {
          event.stopPropagation();
          setTextValue('');
          onChange?.('');
        }}
      />
    </InputAdornment>
  ) : null;

  return (
    <div className="content-row">
      <Field
        data-stacked={stacked}
        autoComplete="off"
        inputRef={inputRef}
        sx={{
          ...(!stacked && {
            paddingInline: fieldLayout.inset / productTokens.space.small,
          }),
          ...sxProps,
        }}
        InputLabelProps={{ shrink: true }}
        InputProps={{
          endAdornment: textValue ? clearButton : null,
          ...(stacked && { notched: false }),
          sx: {
            backgroundColor: 'background.paper',
            minWidth: stacked ? 0 : fieldLayout.minimum,
            ...sxInputProps,
          },
          inputProps: {
            'data-testid': 'field-' + (id ?? 'field'),
          },
        }}
        name={id ?? 'field'}
        id={id}
        data-testid={id ?? 'field'}
        aria-label={label}
        label={
          optional ? (
            <>
              {label}
              <span data-optional="" aria-hidden="true">
                Optional
              </span>
            </>
          ) : (
            label
          )
        }
        placeholder={placeholder}
        value={textValue}
        margin="dense"
        variant="outlined"
        fullWidth={isFullWidth}
        size="small"
        {...textFieldProps}
        onChange={(event) => {
          let error = false;
          // prevent leading zero for number field
          if (textFieldProps?.type === 'number') {
            error = leadingZeroRegex.test(event.target.value);
          }
          if (!error) {
            setTextValue(event.target.value);
            if (onChange) {
              onChange(event.target.value);
            }
          }
        }}
        onKeyDown={(event) => {
          // prevent exponent (if not allowed), decimal (for integer field), or negative - to handle correctly
          if (textFieldProps?.type === 'number') {
            if (!allowNumberExponent && event.key === 'e') {
              event.preventDefault();
            }
            if (forceNumberAsInteger && event.key === '.') {
              event.preventDefault();
            }
            if (textValue.length > 0 && event.key === '-') {
              event.preventDefault();
            }
          }
          //REF bad logic preventing - for non numbers
          // if (
          //   (textFieldProps?.type === 'number' &&
          //     !allowNumberExponent &&
          //     event.key === 'e') ||
          //   (forceNumberAsInteger && event.key === '.') ||
          //   (textValue.length > 0 && event.key === '-')
          // ) {
          //   event.preventDefault();
          // }
          if (event.key === 'Enter' && onEnter) {
            event.preventDefault();
            onEnter(textValue);
          }
        }}
      />
      {infoText && <ButtonInfoField message={infoText} />}
    </div>
  );
}
