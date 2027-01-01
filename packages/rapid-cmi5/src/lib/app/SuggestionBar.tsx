import { useEffect, useRef, type MouseEvent } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { visuallyHidden } from '@mui/utils';
import { suggestionBarLayout } from '@rapid-cmi5/ui';
import type { SuggestedEdit } from './hostOptions';

interface SuggestionBarProps {
  edit: SuggestedEdit | null;
  /** Whether the author asked to see the edit, so that focus goes to it. */
  isWanted: boolean;
  onShown: () => void;
  /** How many changes the slide shows, or nothing while it does not show them yet. */
  changes: number | undefined;
}

const countText = (changes = 0) =>
  changes > 1
    ? `${changes} suggested changes`
    : changes
      ? '1 suggested change'
      : 'Suggested change';

/**
 * Applies or declines the edit that waits on the open slide. After that it only
 * stays when the editor has something to say about the result.
 */
export function SuggestionBar({
  edit,
  isWanted,
  onShown,
  changes,
}: SuggestionBarProps) {
  const place = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const isWaiting = edit?.state === 'waiting';
  const hasResult = edit?.state === 'applied' && edit.canUndo && edit.problem;

  useEffect(() => {
    if (!isWanted || !isWaiting) return;
    bar.current?.focus();
    onShown();
  }, [isWanted, isWaiting, onShown]);

  // The pressed button goes away. A key that is still held down must not press
  // the next one or write into the slide, which gets its focus back otherwise.
  const press = (action: () => void) => (event: MouseEvent) => {
    if (event.detail === 0) place.current?.focus();
    action();
  };

  return (
    // It stays on the page, so that each suggestion is announced.
    <Box ref={place} role="status" tabIndex={-1} sx={suggestionBarLayout.place}>
      {edit && (isWaiting || hasResult) ? (
        // A press that began on another edit must not end on this one.
        <Box
          key={edit.id}
          ref={bar}
          role="group"
          aria-label="Suggested change"
          tabIndex={-1}
          sx={suggestionBarLayout.bar}
        >
          <span>{edit.problem ?? countText(changes)}</span>
          <Button size="small" onClick={press(edit.close)}>
            {isWaiting ? 'Decline' : 'Close'}
          </Button>
          {isWaiting && (
            <Button
              size="small"
              variant="contained"
              disabled={!edit.canApply || changes === undefined}
              onClick={press(edit.apply)}
            >
              Apply
            </Button>
          )}
        </Box>
      ) : (
        edit?.state === 'applied' && (
          <Box component="span" sx={visuallyHidden}>
            Applied
          </Box>
        )
      )}
    </Box>
  );
}
