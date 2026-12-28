import Search from '@mui/icons-material/Search';
import Clear from '@mui/icons-material/Clear';
import {
  alpha,
  CircularProgress,
  IconButton,
  InputAdornment,
  TextField,
  useTheme,
} from '@mui/material';

export function SearchBar({
  searchQuery,
  isDisabled,
  isLoading = false,
  fullWidth = false,
  placeholder = 'Search...',
  inputLabel = placeholder,
  clearLabel = 'Clear search',
  inputRef,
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
  inputRef?: React.Ref<HTMLInputElement>;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
  handleSearchChange: React.ChangeEventHandler<
    HTMLInputElement | HTMLTextAreaElement
  >;
  handleClearSearch: () => void;
}) {
  const theme = useTheme();

  const endAdornment = isLoading ? (
    <InputAdornment position="end">
      <CircularProgress size={16} />
    </InputAdornment>
  ) : searchQuery ? (
    <InputAdornment position="end">
      <IconButton
        size="small"
        aria-label={clearLabel}
        onClick={handleClearSearch}
        edge="end"
        disabled={isDisabled}
        sx={{ width: 24, height: 24, '&:hover': { color: 'primary.main' } }}
      >
        <Clear sx={{ fontSize: 16 }} />
      </IconButton>
    </InputAdornment>
  ) : null;

  return (
    <TextField
      size="small"
      fullWidth={fullWidth}
      inputRef={inputRef}
      placeholder={placeholder}
      value={searchQuery}
      onChange={handleSearchChange}
      disabled={isDisabled}
      sx={{
        mb: 2,
        flexShrink: 0,
        '& .MuiOutlinedInput-root': {
          fontSize: '0.875rem',
          backgroundColor: alpha(theme.palette['background']['paper'], 0.5),
          backdropFilter: 'blur(10px)',
          transition: 'all 0.2s ease',
          '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          '&:hover': {
            backgroundColor: alpha(theme.palette['background']['paper'], 0.7),
          },
          '&.Mui-focused': {
            backgroundColor: alpha(theme.palette['background']['paper'], 0.8),
            boxShadow: `0 0 0 2px ${alpha(theme.palette['primary']['main'], 0.2)}`,
          },
        },
      }}
      slotProps={{
        htmlInput: { 'aria-label': inputLabel, ...inputProps },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <Search sx={{ fontSize: 18, color: 'text.secondary' }} />
            </InputAdornment>
          ),
          endAdornment,
        },
      }}
    />
  );
}
