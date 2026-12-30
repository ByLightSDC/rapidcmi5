import { storageNotice } from '@rapid-cmi5/ui';
import { useEffect, useId, useRef } from 'react';
import {
  Alert,
  Button,
  CircularProgress,
  Paper,
  Stack,
  Typography,
} from '@mui/material';

import type { StorageRoot } from '../../services/storage/writerLock';

const texts: Record<StorageRoot, { title: string; message: string }> = {
  'browser-store': {
    title: 'Another tab has the projects of this browser open',
    message:
      'Only one tab at a time can write them, so that two tabs do not replace each other’s work. The list of these projects is in the other tab.',
  },
  'picked-folders': {
    title: 'Another tab has a project folder open',
    message:
      'Only one tab at a time can write project folders, so that two tabs do not replace each other’s work.',
  },
};

export interface StorageHeldPanelProps {
  store: StorageRoot;
  /** Whether the other tab was asked and has not answered yet. */
  isAsking: boolean;
  /** Why the last attempt did not work. */
  problem?: string;
  onTryAgain: () => void;
  onTakeOver: () => void;
  onClose: () => void;
}

/** Says that this tab waits for another one, and what the author can do. */
export default function StorageHeldPanel({
  store,
  isAsking,
  problem,
  onTryAgain,
  onTakeOver,
  onClose,
}: StorageHeldPanelProps) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { title, message } = texts[store];

  // The panel appears away from the control that was used, so it takes focus.
  useEffect(() => titleRef.current?.focus(), [store]);

  return (
    <Paper
      component="section"
      variant="outlined"
      aria-labelledby={titleId}
      aria-busy={isAsking}
      data-testid="storage-held-panel"
      sx={{ p: 3, borderRadius: 2 }}
    >
      <Typography
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        variant="h2"
        sx={{
          fontSize: storageNotice.heading,
          fontWeight: 600,
          mb: 1,
          outline: 'none',
        }}
      >
        {title}
      </Typography>
      <Typography variant="body1" sx={{ fontSize: storageNotice.body, mb: 2 }}>
        {message}
      </Typography>
      {problem && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {problem}
        </Alert>
      )}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button
          variant="contained"
          disabled={isAsking}
          startIcon={isAsking ? <CircularProgress size={16} /> : undefined}
          onClick={onTakeOver}
        >
          {isAsking
            ? 'Waiting for the other tab...'
            : 'Ask the other tab to hand over'}
        </Button>
        <Button variant="outlined" disabled={isAsking} onClick={onTryAgain}>
          Retry
        </Button>
        <Button variant="text" disabled={isAsking} onClick={onClose}>
          Projects
        </Button>
      </Stack>
    </Paper>
  );
}
