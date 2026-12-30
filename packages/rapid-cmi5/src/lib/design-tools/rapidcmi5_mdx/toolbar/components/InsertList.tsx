import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useId,
  useState,
} from 'react';
import { useCellValue } from '@mdxeditor/gurx';
import { activeEditor$ } from '@mdxeditor/editor';
import { $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical';
import { Box, Stack, Typography } from '@mui/material';
import { controlSizes, productTokens, SearchBar } from '@rapid-cmi5/ui';
import {
  findEntries,
  type InsertBlock,
  type InsertEntry,
  useInsertEntries,
} from './insertEntries';

/** Restore the slide selection before dispatch and give a dialog a safe return target. */
export function insertAtCursor(
  editor: LexicalEditor | null,
  entry: InsertBlock,
  focusTarget: HTMLElement | null,
) {
  const run = () => {
    focusTarget?.focus({ preventScroll: true });
    entry.insert();
  };
  const hasCursor = editor
    ?.getEditorState()
    .read(() => $isRangeSelection($getSelection()));
  if (editor && hasCursor) editor.focus(run);
  else run();
}

const rowId = ({ id }: InsertEntry) => `insert-${id}`;

function InsertRow({
  entry,
  isMarked,
  onChoose,
}: {
  entry: InsertEntry;
  isMarked: boolean;
  onChoose: () => void;
}) {
  const refusal = 'search' in entry ? undefined : entry.refusal;
  return (
    <Stack
      id={rowId(entry)}
      data-testid={rowId(entry)}
      role="option"
      tabIndex={-1}
      aria-selected={isMarked}
      aria-disabled={Boolean(refusal)}
      direction="row"
      spacing={1.5}
      onClick={onChoose}
      sx={{
        alignItems: 'center',
        px: 1,
        py: 0.5,
        minHeight: productTokens.minHeight.control,
        borderRadius: 1,
        // A click must not take the selection out of the slide.
        userSelect: 'none',
        cursor: refusal ? 'default' : 'pointer',
        opacity: refusal ? 0.6 : 1,
        bgcolor: isMarked ? 'action.selected' : undefined,
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <entry.Icon size={controlSizes.icon} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2">{entry.name}</Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block' }}
        >
          {refusal ?? entry.description}
        </Typography>
      </Box>
    </Stack>
  );
}

/**
 * One searchable list of every block that the editor can insert. The search
 * field keeps the focus while the arrow keys move through the rows and Enter
 * inserts the marked one.
 */
export function InsertList({
  searchRef,
  help,
  onClose,
}: {
  searchRef: RefObject<HTMLInputElement>;
  /** Shown beside the search field. */
  help?: ReactNode;
  /** Runs when Escape is pressed and there is no search text to clear. */
  onClose: () => void;
}) {
  const activeEditor = useCellValue(activeEditor$);
  const { entries, forms } = useInsertEntries();
  const [query, setQuery] = useState('');
  const [markedIndex, setMarkedIndex] = useState(0);
  const listId = useId();
  const rows = findEntries(entries, query);
  const groups = [...new Set(rows.map(({ group }) => group))];
  const marked = rows.at(markedIndex);

  const search = (text: string) => {
    const name = text.trim().toLowerCase();
    const exact = findEntries(entries, text).findIndex(
      (entry) => entry.name.toLowerCase() === name,
    );
    setQuery(text);
    setMarkedIndex(Math.max(exact, 0));
  };

  /**
   * The search field holds the selection of the page. An insert that waits for a
   * file would then not find the cursor and add its block at the end of the slide,
   * so the editor takes the selection back first. The row then takes the focus,
   * because a dialog returns it on closing, and a slide that gets it back that way
   * moves the cursor to its start. Focusing an editor without a cursor would give
   * it one, and the insert refuses that case itself.
   */
  const insert = (entry: InsertBlock) => {
    insertAtCursor(activeEditor, entry, document.getElementById(rowId(entry)));
  };

  const choose = (entry: InsertEntry) => {
    setMarkedIndex(rows.indexOf(entry));
    if ('search' in entry) {
      search(entry.search);
      searchRef.current?.focus();
    } else if (!entry.refusal) {
      insert(entry);
    }
  };

  const mark = (index: number) => {
    setMarkedIndex(index);
    document
      .getElementById(rowId(rows[index]))
      ?.scrollIntoView({ block: 'nearest' });
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    // An input method uses the same keys to pick its own suggestions.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      if (query) search('');
      else onClose();
    } else if (!marked) {
      return;
    } else if (event.key === 'ArrowDown') {
      mark((markedIndex + 1) % rows.length);
    } else if (event.key === 'ArrowUp') {
      mark((markedIndex + rows.length - 1) % rows.length);
    } else if (event.key === 'Enter') {
      choose(marked);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <Stack
        direction="row"
        sx={{
          alignItems: 'flex-start',
          px: 2,
          pt: 2,
          // Inputs change slowly in the theme. In a panel that is just opening
          // the field would stay hidden for a moment and refuse the focus. The
          // doubled class wins over the theme also after the theme is switched.
          '&& .MuiInputBase-root': { transition: 'none' },
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <SearchBar
            searchQuery={query}
            isDisabled={false}
            fullWidth
            placeholder="Search blocks"
            inputRef={searchRef}
            inputProps={{
              role: 'combobox',
              autoComplete: 'off',
              'aria-autocomplete': 'list',
              'aria-expanded': rows.length > 0,
              'aria-controls': listId,
              'aria-activedescendant': marked && rowId(marked),
              onKeyDown: handleKeyDown,
            }}
            handleSearchChange={(event) => search(event.target.value)}
            handleClearSearch={() => search('')}
          />
        </Box>
        {help}
      </Stack>
      <Box
        id={listId}
        role="listbox"
        aria-label="Blocks"
        onKeyDown={handleKeyDown}
        sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 1, pb: 2 }}
      >
        {groups.map((group) => (
          <Box key={group} role="group" aria-label={group}>
            <Typography
              aria-hidden
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', px: 1, pt: 1 }}
            >
              {group}
            </Typography>
            {rows
              .filter((entry) => entry.group === group)
              .map((entry) => (
                <InsertRow
                  key={entry.id}
                  entry={entry}
                  isMarked={entry === marked}
                  onChoose={() => choose(entry)}
                />
              ))}
          </Box>
        ))}
      </Box>
      {rows.length === 0 && (
        <Typography role="status" sx={{ px: 2, pb: 2, flex: 1 }}>
          No matching blocks
        </Typography>
      )}
      {forms}
    </>
  );
}
