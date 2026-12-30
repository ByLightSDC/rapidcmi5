/*
  This modal is for allowing a user to search through data and select one or multiple items.
  Additional functions allow for the item to be expanded or modified.
  No API methods should be included in this, it is purely a UI component.
*/

import {
  selectionDialog,
  selectionList,
  selectionRow,
} from '../styles/theme/selection';
import { useForm, Controller } from 'react-hook-form';
import { useEffect, useCallback, useRef, useState, ReactNode } from 'react';
/* MUI */
import {
  Alert,
  AlertTitle,
  IconButton,
  Radio,
  RadioGroup,
  FormControlLabel,
  FormControl,
  Typography,
  Stack,
  Box,
  Chip,
  useTheme,
} from '@mui/material';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
} from 'lucide-react';
import { controlSizes } from '../styles/theme/controls';

import ModalDialog from './ModalDialog';
import { SearchBar } from '../inputs/SearchBar';

import { getErrorMessage } from '../utility/errors';
import { useDebounce } from '../utility/debounce';

const itemsPerPage = 25;
export interface PaginatedItemsResult<T> {
  body?: {
    data?: T[];
    totalCount?: number;
    totalPages?: number;
  };
  error: unknown;
  isPending: boolean;
}

export interface DynamicModalProps<T> {
  /** Controls whether the dialog is open. The parent owns this state. */
  open: boolean;
  /** Called when the dialog should close (cancel, backdrop click, or after submit). */
  onClose: () => void;
  /** Called with the selected items in the order they were chosen. */
  onSelect: (items: T[]) => void;
  /**
   * Called by the modal each render with the current search/pagination state.
   * Should return the paginated query result — the modal derives items,
   * totalCount, totalPages, isLoading, and error from this.
   */
  fetchItems: (
    search: string,
    limit: number,
    offset: number,
  ) => PaginatedItemsResult<T>;

  /** Returns a stable unique ID for each item */
  getItemId: (item: T) => string;
  /**
   * Renders the content inside a selectable card.
   * @param isExpanded - whether the item is currently expanded
   * @param onToggleExpand - call with the MouseEvent to toggle expand (stops propagation internally)
   */
  renderItem: (
    item: T,
    isSelected: boolean,
    isExpanded: boolean,
    onToggleExpand: (e: React.MouseEvent) => void,
  ) => ReactNode;
  // --- Text / labels ---
  /** Dialog title (default: "Select Item") */
  title?: string;
  /** Search field placeholder (default: "Search...") */
  searchPlaceholder?: string;
  /** Empty-state heading when no search is active (default: "No items") */
  emptyTitle?: string;
  /** Empty-state body when no search is active (default: "No items to display") */
  emptyDescription?: string;
  /** Noun used in count labels, e.g. "scenario" → "42 scenarios" (default: "item") */
  itemLabel?: string;
  /** Label for the single-select confirm button (default: "Select") */
  confirmLabel?: string;
  // --- Multi-select ---
  /** Enable checkbox-style multi-selection */
  multiSelect?: boolean;
}

interface SelectionFormData {
  selectedId: string;
}

export function DynamicModal<T>({
  open,
  onClose,
  onSelect,
  fetchItems,
  getItemId,
  renderItem,
  title = 'Select Item',
  searchPlaceholder = 'Search...',
  emptyTitle = 'No items',
  emptyDescription = 'No items to display',
  itemLabel = 'item',
  confirmLabel = 'Select',
  multiSelect = false,
}: DynamicModalProps<T>) {
  const theme = useTheme();

  // --- Search & pagination (managed internally) ---
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 500);
  const [currentPage, setCurrentPage] = useState(1);

  // --- Fetch ---
  const {
    body,
    error,
    isPending: isLoading,
  } = fetchItems(
    debouncedSearch,
    itemsPerPage,
    (currentPage - 1) * itemsPerPage,
  );

  const items = body?.data ?? [];
  const totalCount = body?.totalCount ?? 0;
  const totalPages = body?.totalPages ?? 0;

  // --- Selection ---
  const [selectedItems, setSelectedItems] = useState<Map<string, T>>(new Map());

  // --- Expand ---
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const contentRef = useRef<HTMLDivElement>(null);

  // Reset to first page whenever the search query changes
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch]);

  // Single-select form
  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<SelectionFormData>({ defaultValues: { selectedId: '' } });
  const selectedId = watch('selectedId');

  const colors = {
    background: theme.palette.background.default,
    surfaceHover: theme.palette.action.hover,
    textPrimary: theme.palette.text.primary,
    textSecondary: theme.palette.text.secondary,
    textDisabled: theme.palette.text.disabled,
  };

  // Reset local UI state on close (query data stays cached for next open)
  useEffect(() => {
    if (!open) {
      reset({ selectedId: '' });
      setSearchQuery('');
      setCurrentPage(1);
      setSelectedItems(new Map());
      setExpandedIds(new Set());
    }
  }, [open, reset]);

  // Scroll to top on page change
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentPage]);

  // --- Handlers ---
  const onSubmit = (formData: SelectionFormData) => {
    const found = items.find((item) => getItemId(item) === formData.selectedId);
    if (!found) return;
    onSelect([found]);
    onClose();
  };

  const onMultiSubmit = () => {
    if (!multiSelect) return;
    onSelect(Array.from(selectedItems.values()));
    onClose();
  };

  const handleMultiToggle = (id: string, item: T) => {
    setSelectedItems((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else next.set(id, item);
      return next;
    });
  };

  const handleToggleExpand = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) setCurrentPage(newPage);
  };

  const startItem = (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalCount);

  return (
    <ModalDialog
      title={title}
      buttons={[
        'Cancel',
        multiSelect
          ? `Add ${selectedItems.size} ${itemLabel}${selectedItems.size === 1 ? '' : 's'}`
          : confirmLabel,
      ]}
      disableSubmit={
        isLoading || (multiSelect ? selectedItems.size === 0 : !selectedId)
      }
      handleAction={(index) => {
        if (index === 0) return onClose();
        if (multiSelect) return onMultiSubmit();
        return handleSubmit(onSubmit)();
      }}
      onDismiss={onClose}
      maxWidth={false}
      dialogProps={{
        open,
        onClose,
        fullWidth: true,
        sx: { '& .MuiDialog-paper': selectionDialog },
      }}
      actionStart={
        totalPages > 1 && (
          <Box
            sx={{
              mr: 'auto',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 1,
            }}
          >
            <Typography
              variant="caption"
              sx={{ color: colors.textSecondary, mr: 1 }}
            >
              {startItem}–{endItem} of {totalCount}
            </Typography>
            <IconButton
              aria-label="Show First Page"
              size="small"
              onClick={() => handlePageChange(1)}
              disabled={currentPage === 1 || isLoading}
              sx={{
                color: colors.textSecondary,
                '&:hover': { bgcolor: colors.surfaceHover },
                '&.Mui-disabled': { color: colors.textDisabled },
              }}
            >
              <ChevronsLeft aria-hidden size={controlSizes.icon} />
            </IconButton>
            <IconButton
              aria-label="Show Previous Page"
              size="small"
              onClick={() => handlePageChange(currentPage - 1)}
              disabled={currentPage === 1 || isLoading}
              sx={{
                color: colors.textSecondary,
                '&:hover': { bgcolor: colors.surfaceHover },
                '&.Mui-disabled': { color: colors.textDisabled },
              }}
            >
              <ChevronLeft aria-hidden size={controlSizes.icon} />
            </IconButton>
            <Box
              sx={{
                px: 1.5,
                py: 0.5,
                borderRadius: 1,
                bgcolor: colors.background,

                textAlign: 'center',
              }}
            >
              <Typography
                variant="caption"
                fontWeight={600}
                sx={{ color: colors.textPrimary }}
              >
                {currentPage} / {totalPages}
              </Typography>
            </Box>
            <IconButton
              aria-label="Show Next Page"
              size="small"
              onClick={() => handlePageChange(currentPage + 1)}
              disabled={currentPage === totalPages || isLoading}
              sx={{
                color: colors.textSecondary,
                '&:hover': { bgcolor: colors.surfaceHover },
                '&.Mui-disabled': { color: colors.textDisabled },
              }}
            >
              <ChevronRight aria-hidden size={controlSizes.icon} />
            </IconButton>
            <IconButton
              aria-label="Show Last Page"
              size="small"
              onClick={() => handlePageChange(totalPages)}
              disabled={currentPage === totalPages || isLoading}
              sx={{
                color: colors.textSecondary,
                '&:hover': { bgcolor: colors.surfaceHover },
                '&.Mui-disabled': { color: colors.textDisabled },
              }}
            >
              <ChevronsRight aria-hidden size={controlSizes.icon} />
            </IconButton>
          </Box>
        )
      }
    >
      <>
        <Box data-dialog-focus>
          <SearchBar
            searchQuery={searchQuery}
            isDisabled={isLoading}
            isLoading={isLoading}
            fullWidth
            placeholder={searchPlaceholder}
            handleSearchChange={(e) => setSearchQuery(e.target.value)}
            handleClearSearch={() => setSearchQuery('')}
          />
        </Box>

        {/* Content */}
        <Box ref={contentRef} sx={selectionList}>
          {multiSelect && selectedItems.size > 0 && (
            <Box>
              <Chip
                icon={<CircleCheck aria-hidden size={controlSizes.smallIcon} />}
                label={`${selectedItems.size} selected`}
                size="small"
              />
            </Box>
          )}
          {error ? (
            <Alert severity="error">
              <AlertTitle>Something went wrong</AlertTitle>
              {getErrorMessage(error)}
            </Alert>
          ) : items.length === 0 ? (
            <Stack
              spacing={1}
              sx={{ p: 'var(--rc-page-pad)', textAlign: 'center' }}
            >
              <Typography variant="subtitle1">
                {searchQuery ? 'No results found' : emptyTitle}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {emptyDescription}
              </Typography>
            </Stack>
          ) : multiSelect ? (
            /* ── Multi-select list ── */
            <Box>
              <Stack>
                {items.map((item) => {
                  const id = getItemId(item);
                  const isSelected = selectedItems.has(id);
                  const isExpanded = expandedIds.has(id);
                  return (
                    <Box
                      key={id}
                      sx={selectionRow(isSelected)}
                      onClick={() => handleMultiToggle(id, item)}
                    >
                      {renderItem(item, isSelected, isExpanded, (e) =>
                        handleToggleExpand(id, e),
                      )}
                    </Box>
                  );
                })}
              </Stack>
            </Box>
          ) : (
            /* ── Single-select list ── */
            <Box>
              <FormControl error={!!errors.selectedId} fullWidth>
                <Controller
                  name="selectedId"
                  control={control}
                  rules={{ required: 'Please select an item' }}
                  render={({ field }) => (
                    <RadioGroup {...field}>
                      <Stack>
                        {items.map((item) => {
                          const id = getItemId(item);
                          const isSelected = selectedId === id;
                          const isExpanded = expandedIds.has(id);
                          return (
                            <Box
                              key={id}
                              sx={selectionRow(isSelected)}
                              onClick={() => field.onChange(id)}
                            >
                              <FormControlLabel
                                value={id}
                                control={<Radio />}
                                sx={{
                                  m: 0,
                                  width: '100%',
                                  '& .MuiFormControlLabel-label': {
                                    flex: 1,
                                    minWidth: 0,
                                  },
                                }}
                                label={renderItem(
                                  item,
                                  isSelected,
                                  isExpanded,
                                  (e) => handleToggleExpand(id, e),
                                )}
                              />
                            </Box>
                          );
                        })}
                      </Stack>
                    </RadioGroup>
                  )}
                />
                {!!errors.selectedId?.message && (
                  <Typography
                    variant="caption"
                    color="error"
                    sx={{ mt: 2, display: 'block' }}
                  >
                    {errors.selectedId.message}
                  </Typography>
                )}
              </FormControl>
            </Box>
          )}
        </Box>
      </>
    </ModalDialog>
  );
}
