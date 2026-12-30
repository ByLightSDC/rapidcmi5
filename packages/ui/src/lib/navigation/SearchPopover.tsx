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
  GroupLabel,
  MenuContent,
  menuPaper,
  menuRow,
} from './MenuContent';
import type { ActionMenuProps } from './ActionMenu';

export interface SearchPopoverProps extends Omit<ActionMenuProps, 'groups'> {
  /** Supply a function to keep the feature's own aliases, filtering and order. */
  groups: readonly ActionGroup[] | ((query: string) => readonly ActionGroup[]);
  selectedId?: string;
  emptyText?: string;
}

const Surface = styled(Popover)({
  '& .MuiPopover-paper': {
    ...menuPaper,
    display: 'flex',
    flexDirection: 'column',
    padding: layout.inset,
  },
});

const Field = styled('label')({
  display: 'flex',
  alignItems: 'center',
  padding: layout.groupInset,
  gap: 'var(--rc-gap)',
  color: 'var(--rc-muted)',
  borderBottom: 'solid var(--rc-divider)',
  borderBottomWidth: layout.border,
  '&:focus-within': { borderBottomColor: 'var(--rc-focus)' },
  '& input': {
    flex: 1,
    minWidth: 0,
    border: 0,
    outline: 'none',
    background: 'transparent',
    fontFamily: 'var(--rc-ui)',
    fontSize: layout.text,
    color: 'var(--rc-text)',
  },
});

const Results = styled('div')({ overflowY: 'auto' });
const Option = styled('div')({
  ...menuRow,
  cursor: 'pointer',
  '&[aria-disabled=true]': {
    ...menuRow['&[aria-disabled=true]'],
    cursor: 'default',
  },
  '&[data-active=true]': {
    color: 'var(--rc-link)',
    backgroundColor: 'var(--rc-tint)',
  },
});

function SearchList({
  label,
  groups,
  selectedId,
  emptyText = 'No results',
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
          items: group.items.filter((item) =>
            item.label.toLowerCase().includes(filter),
          ),
        }));
  const enabled = visible
    .flatMap((group) => group.items)
    .filter((item) => !item.disabledReason);
  const active =
    enabled.find((item) => item.id === marked) ??
    enabled.find((item) => item.label.toLowerCase() === filter) ??
    enabled[0];
  const rowId = (item: MenuAction) =>
    `${listId}-${encodeURIComponent(item.id)}`;
  const markedRow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    markedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [active?.id, query]);

  function search(value: string) {
    setQuery(value);
    setMarked(undefined);
  }
  function choose(item: MenuAction) {
    if (item.disabledReason) return;
    onClose();
    item.onSelect();
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      event.stopPropagation();
      return;
    }
    const key = event.key;
    if (key === 'Escape' && query) search('');
    else if (key === 'Enter') {
      if (active) choose(active);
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
          onChange={(event) => search(event.target.value)}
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
                        item.disabledReason ? id + '-reason' : undefined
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
  const { id, anchorEl, onClose, label } = props;
  return (
    <Surface
      id={id}
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={onClose}
      anchorOrigin={{ horizontal: 'left', vertical: 'bottom' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': label } }}
    >
      {anchorEl && <SearchList {...props} />}
    </Surface>
  );
}
