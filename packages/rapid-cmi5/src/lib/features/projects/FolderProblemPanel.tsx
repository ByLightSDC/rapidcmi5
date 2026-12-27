import { useEffect, useId, useRef } from 'react';
import { Button, Paper, Stack, Typography } from '@mui/material';

import {
  FolderPermissionError,
  FolderUnavailableError,
} from '../../services/storage/folderStore';

export interface FolderProblemPanelProps {
  problem: FolderPermissionError | FolderUnavailableError;
  onTryAgain: () => void;
  onChooseFolder: () => void;
  onClose: () => void;
}

/** Says why a recent project did not open, and keeps it in the list. */
export default function FolderProblemPanel({
  problem,
  onTryAgain,
  onChooseFolder,
  onClose,
}: FolderProblemPanelProps) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // The panel appears away from the control that was used, so it takes focus.
  useEffect(() => titleRef.current?.focus(), [problem]);

  return (
    <Paper
      component="section"
      variant="outlined"
      aria-labelledby={titleId}
      data-testid="folder-problem-panel"
      sx={{ p: 3, borderRadius: 2 }}
    >
      <Typography
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        variant="h2"
        sx={{ fontSize: '18px', fontWeight: 600, mb: 1, outline: 'none' }}
      >
        The project was not opened
      </Typography>
      <Typography variant="body1" sx={{ fontSize: '14px', mb: 2 }}>
        {problem.message}
      </Typography>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button variant="contained" onClick={onTryAgain}>
          {problem instanceof FolderPermissionError ? 'Grant access' : 'Retry'}
        </Button>
        <Button variant="outlined" onClick={onChooseFolder}>
          Choose folder
        </Button>
        <Button variant="text" onClick={onClose}>
          Projects
        </Button>
      </Stack>
    </Paper>
  );
}
