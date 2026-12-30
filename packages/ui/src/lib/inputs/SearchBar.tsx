import { Search, X } from 'lucide-react';
import {
  CircularProgress,
  InputAdornment,
  TextField,
  styled,
} from '@mui/material';
import { controlSizes } from '../styles/theme/controls';
import { productTokens } from '../styles/theme/tokens';
import { searchLayout as size } from '../styles/theme/workspace';
import { ToolButton } from './buttons/ToolButton';

/** A search input and its order selector share the same height and surface. */
export const SearchField = styled(TextField)(({ theme }) => ({
  '& .MuiOutlinedInput-root': {
    fontSize: size.text,
    backgroundColor: theme.palette.background.paper,
    borderRadius: size.radius,
    boxShadow: size.shadow,
    minHeight: size.height,
    paddingInline: size.inset,
    '& fieldset': { borderColor: theme.palette.divider },
    '&:hover fieldset': { borderColor: theme.palette.text.secondary },
    '&.Mui-focused fieldset': {
      borderWidth: productTokens.focusWidth,
      borderColor: theme.palette.primary.main,
    },
    '& input::-webkit-input-placeholder, & input::-moz-placeholder': {
      color: theme.palette.text.secondary,
      opacity: 1,
    },
    '& .MuiInputAdornment-positionStart': { marginRight: size.gap },
    '& .MuiSelect-select.MuiSelect-outlined': {
      paddingLeft: 0,
      paddingRight: controlSizes.icon,
    },
    '& kbd': {
      minWidth: size.hint,
      textAlign: 'center',
      backgroundColor: productTokens.surface[theme.palette.mode].outline,
      border: 'solid',
      borderWidth: size.border,
      borderColor: theme.palette.divider,
      borderRadius: productTokens.radius.control / 2,
    },
    '&:focus-within kbd': { display: 'none' },
    [theme.breakpoints.down('sm')]: {
      '& kbd': { display: 'none' },
    },
  },
}));

export function SearchBar({
  searchQuery,
  isDisabled,
  isLoading = false,
  fullWidth = false,
  placeholder = 'Search...',
  inputLabel = placeholder,
  clearLabel = 'Clear search',
  inputRef,
  shortcut,
  inputProps,
  handleSearchChange,
  handleClearSearch,
}: {
  searchQuery: string;
  isDisabled: boolean;
  isLoading?: boolean;
  fullWidth?: boolean;
  placeholder?: string;
  inputLabel?: string;
  clearLabel?: string;
  shortcut?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
  handleSearchChange: React.ChangeEventHandler<
    HTMLInputElement | HTMLTextAreaElement
  >;
  handleClearSearch: () => void;
}) {
  const endAdornment = isLoading ? (
    <InputAdornment position="end">
      <CircularProgress size={controlSizes.smallIcon} />
    </InputAdornment>
  ) : searchQuery ? (
    <InputAdornment position="end">
      <ToolButton
        Icon={X}
        label={clearLabel}
        onClick={handleClearSearch}
        edge="end"
        disabled={isDisabled}
      />
    </InputAdornment>
  ) : shortcut ? (
    <InputAdornment position="end">
      <kbd aria-hidden="true">{shortcut}</kbd>
    </InputAdornment>
  ) : null;

  return (
    <SearchField
      size="small"
      fullWidth={fullWidth}
      inputRef={inputRef}
      placeholder={placeholder}
      value={searchQuery}
      onChange={handleSearchChange}
      disabled={isDisabled}
      sx={{ mb: shortcut ? 0 : 2, flexShrink: 0 }}
      slotProps={{
        htmlInput: {
          'aria-label': inputLabel,
          'aria-keyshortcuts': shortcut,
          ...inputProps,
        },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <Search size={size.icon} aria-hidden="true" />
            </InputAdornment>
          ),
          endAdornment,
        },
      }}
    />
  );
}
