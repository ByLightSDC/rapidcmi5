import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import Popover from '@mui/material/Popover';
import { styled } from '@mui/material/styles';
import { Search } from 'lucide-react';
import { menuLayout as layout } from '../styles/theme/workspace';
import {
  type ActionGroup,
  type MenuAction,
  MenuContent,
  menuRow,
} from './MenuContent';
import type { ActionMenuProps } from './ActionMenu';

export type SearchAction =
  | MenuAction
  | (Omit<MenuAction, 'onSelect'> & { search: string });
export type SearchGroup = ActionGroup<SearchAction>;

export interface SearchPopoverProps extends Omit<ActionMenuProps, 'groups'> {
  /** Supply a function to keep the feature's own aliases, filtering and order. */
  groups: readonly SearchGroup[] | ((query: string) => readonly SearchGroup[]);
  /** Handle dismissal and return focus to the editor instead of the trigger. */
  onDismiss?: () => void;
  onQueryChange?: (value: string) => void;
  /** Reserve the space above the trigger for the workspace header. */
  belowAnchor?: boolean;
  selectedId?: string;
  emptyText?: string;
}

const Surface = styled(Popover)({
  '& .MuiPopover-paper': {
    ...layout.paper,
    width: layout.searchWidth,
    maxHeight: `min(${layout.searchHeight}px, calc(100dvh - ${2 * layout.rowInset}px))`,
    display: 'flex',
    flexDirection: 'column',
    padding: layout.padding,
  },
});

const Field = styled('label')({
  display: 'flex',
  alignItems: 'center',
  padding: layout.searchInset,
  marginBottom: layout.searchGap,
  gap: 'var(--rc-gap)',
  color: 'var(--rc-muted)',
  borderBottom: 'solid var(--rc-divider)',
  borderBottomWidth: layout.border,
  '&:focus-within': {
    outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    outlineOffset: 'calc(-1 * var(--rc-focus-width))',
    borderRadius: layout.searchRadius,
    borderBottomColor: 'transparent',
  },
  '& input': {
    flex: 1,
    minWidth: 0,
    border: 0,
    '&:focus': { outline: 'none' },
    background: 'transparent',
    fontFamily: 'var(--rc-ui)',
    fontSize: layout.text,
    lineHeight: 1.52,
    color: 'var(--rc-heading)',
  },
});

const GroupLabel = styled('span')(layout.searchLabel);
const Results = styled('div')({ overflowY: 'auto' });
const Option = styled('div')({
  ...menuRow,
  minHeight: layout.searchRow,
  paddingInline: 'var(--rc-row)',
  cursor: 'pointer',
  '&[aria-disabled=true]': {
    ...menuRow['&[aria-disabled=true]'],
    cursor: 'default',
  },
});

function SearchList({
  label,
  groups,
  selectedId,
  emptyText = 'No results',
  onDismiss,
  onQueryChange,
  onClose,
}: SearchPopoverProps) {
  const listId = useId();
  const [query, setQuery] = useState('');
  const [marked, setMarked] = useState(selectedId);
  const filter = query.trim().toLowerCase();
  const visible =
    typeof groups === 'function'
      ? groups(query)
      : groups.map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              item.label.toLowerCase().includes(filter) ||
              item.detail?.toLowerCase().includes(filter),
          ),
        }));
  const enabled = visible
    .flatMap((group) => group.items)
    .filter((item) => !item.disabledReason);
  const active =
    enabled.find((item) => item.id === marked) ??
    enabled.find((item) => item.label.toLowerCase() === filter) ??
    enabled[0];
  const rowId = (item: SearchAction) =>
    `${listId}-${encodeURIComponent(item.id)}`;
  const markedRow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    markedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [active?.id, query]);

  function search(value: string) {
    setQuery(value);
    setMarked(undefined);
  }
  function choose(item: SearchAction) {
    if (item.disabledReason) return;
    if ('search' in item) {
      search(item.search);
      return;
    }
    onClose();
    item.onSelect();
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      event.stopPropagation();
      return;
    }
    const key = event.key;
    if (key === 'Escape' && query && !onDismiss) search('');
    else if (key === 'Enter') {
      if (active) choose(active);
      else if (!visible.some((group) => group.items.length)) onDismiss?.();
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && active) {
      const offset = key === 'ArrowDown' ? 1 : -1;
      const next =
        enabled[
          (enabled.indexOf(active) + enabled.length + offset) % enabled.length
        ];
      setMarked(next.id);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  return (
    <>
      <Field>
        <Search size={layout.icon} aria-hidden="true" />
        <input
          autoFocus
          role="combobox"
          aria-label={label}
          placeholder={label}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={active && rowId(active)}
          value={query}
          onChange={(event) => {
            onQueryChange?.(event.target.value);
            search(event.target.value);
          }}
          onKeyDown={navigate}
        />
      </Field>
      <Results id={listId} role="listbox" aria-label={label}>
        {visible.map(
          (group, index) =>
            group.items.length > 0 && (
              <div
                key={index}
                role={group.label ? 'group' : 'presentation'}
                aria-label={group.label}
              >
                {group.label && <GroupLabel>{group.label}</GroupLabel>}
                {group.items.map((item) => {
                  const id = rowId(item);
                  return (
                    <Option
                      key={item.id}
                      id={id}
                      ref={item === active ? markedRow : undefined}
                      role="option"
                      aria-label={item.label}
                      aria-selected={item.id === selectedId}
                      aria-disabled={Boolean(item.disabledReason)}
                      aria-describedby={
                        item.disabledReason || item.detail
                          ? id + '-reason'
                          : undefined
                      }
                      data-active={item === active}
                      data-danger={item.danger}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(item)}
                    >
                      <MenuContent item={item} reasonId={id + '-reason'} />
                    </Option>
                  );
                })}
              </div>
            ),
        )}
      </Results>
      {!visible.some((group) => group.items.length > 0) && (
        <div role="status">{emptyText}</div>
      )}
    </>
  );
}

export function SearchPopover(props: SearchPopoverProps) {
  const { id, anchorEl, onClose, onDismiss, label, belowAnchor } = props;
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!belowAnchor || !anchorEl) return;
    const fit = () =>
      setTop(Math.ceil(anchorEl.getBoundingClientRect().bottom));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [belowAnchor, anchorEl]);
  return (
    <Surface
      id={id}
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={onDismiss ?? onClose}
      disableRestoreFocus={Boolean(onDismiss)}
      anchorOrigin={{ horizontal: 'left', vertical: 'bottom' }}
      marginThreshold={belowAnchor ? layout.rowInset : undefined}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-label': label,
          style: belowAnchor
            ? {
                maxHeight: `min(${layout.searchHeight}px, calc(100dvh - ${top + layout.rowInset}px))`,
              }
            : undefined,
        },
      }}
    >
      {anchorEl && <SearchList {...props} />}
    </Surface>
  );
}
