import { projectFiles, EditorIcon, useToaster } from '@rapid-cmi5/ui';
import { RotateCcw, Trash2 } from 'lucide-react';
import {
  Alert,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Checkbox,
  Chip,
  Tooltip,
  tooltipClasses,
  TooltipProps,
  styled,
  Button,
  Stack,
  Typography,
  Box,
  CircularProgress,
} from '@mui/material';
import {
  FileStatus,
  isDeletedStatus,
  stagedStatuses,
} from '../../../../../services/git/StatusMatrix';
import { AuthorError } from '../../../../../services/course/authorError';
import path from 'path-browserify';

import type { ModifiedFile } from '../../../../../services/git/types';

const NoMaxWidthTooltip = styled(({ className, ...props }: TooltipProps) => (
  <Tooltip
    placement="right-end"
    arrow
    classes={{ popper: className }}
    {...props}
  />
))({
  [`& .${tooltipClasses.tooltip}`]: {
    maxWidth: 'none',
  },
});

const statusLabels: Record<FileStatus, string> = {
  untracked: 'Untracked',
  added: 'Added',
  added_with_changes: 'Added (Unstaged Changes)',
  unmodified: 'Unmodified',
  modified: 'Modified',
  staged: 'Staged',
  staged_with_changes: 'Staged (Unstaged Changes)',
  deleted_unstaged: 'Deleted',
  deleted_staged: 'Deleted',
  deleted_staged_with_changes: 'Deleted (Staged, Modified)',
  deleted_staged_with_rename: 'Deleted (Staged, Renamed)',
  added_then_deleted: 'Added Then Deleted',
  unknown: 'Unknown',
};

const statusMap: Record<
  FileStatus,
  { color: 'default' | 'success' | 'warning' | 'error' | 'info' }
> = {
  untracked: { color: 'default' },
  added: { color: 'success' },
  added_with_changes: { color: 'warning' },
  unmodified: { color: 'default' },
  modified: { color: 'warning' },
  staged: { color: 'success' },
  staged_with_changes: { color: 'warning' },
  deleted_unstaged: { color: 'error' },
  deleted_staged: { color: 'success' },
  deleted_staged_with_changes: { color: 'warning' },
  deleted_staged_with_rename: { color: 'success' },
  added_then_deleted: { color: 'default' },
  unknown: { color: 'default' },
};

const getStatusChip = (status: FileStatus) => (
  <Chip
    sx={{ fontSize: '0.75rem', height: 'auto', py: 0.25, px: 0.5 }}
    label={statusLabels[status]}
    color={statusMap[status].color}
  />
);

export const gitTableCellHeaderStyle = {
  fontWeight: 'bold',
  py: 1,
  lineHeight: 1,
};

export default function GitFileStatus({
  modifiedFiles,
  handleStageAll,
  handleUnstageAll,
  handeleStageFile,
  handeleUnStageFile,
  handleRevertFile,
  handleRemoveFile,
  handleGetDiff,
  handleNavToFile,
  gettingRepoStatus,
  isStatusStale = false,
  handleReadStatus,
}: {
  modifiedFiles: ModifiedFile[];
  handleStageAll?: () => Promise<void>;
  handleUnstageAll?: () => Promise<void>;
  handeleStageFile?: (filepath: string) => Promise<void>;
  handeleUnStageFile?: (filepath: string) => Promise<void>;
  handleRevertFile?: (filepath: string) => Promise<void>;
  handleRemoveFile?: (filepath: string) => void;
  handleNavToFile?: (filepath: string) => void;
  handleGetDiff?: (
    filepath: string,
  ) => Promise<{ oldFile: string; newFile: string }>;
  gettingRepoStatus: boolean;
  isStatusStale?: boolean;
  handleReadStatus?: () => Promise<void>;
}) {
  const displayToaster = useToaster();
  // A list that is being read or could not be read may not match the index.
  const isLocked = gettingRepoStatus || isStatusStale;
  const shouldStageAll =
    modifiedFiles.length > 0 &&
    modifiedFiles.every((file) => stagedStatuses.includes(file.status));

  const showStageError = (isStaging: boolean, name: string, error: unknown) =>
    displayToaster({
      message:
        error instanceof AuthorError
          ? error.message
          : `Could not ${isStaging ? 'stage' : 'unstage'} ${name}.`,
      severity: 'error',
    });

  return (
    <TableContainer
      component={Paper}
      elevation={0}
      sx={{
        width: '100%',
        maxHeight: '80vh',
        minHeight: 250,
        borderRadius: 2,
        border: 1,
        borderColor: 'divider',
        mt: 3,
        overflowY: 'auto',
      }}
    >
      {gettingRepoStatus && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            py: 1.5,
            px: 2.5,
            backgroundColor: 'primary.lighter',
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <CircularProgress size={18} thickness={4} />
          <Typography variant="body2" color="text.primary" fontWeight={500}>
            Calculating repository status...
          </Typography>
        </Box>
      )}

      {isStatusStale && !gettingRepoStatus && (
        <Alert
          severity="warning"
          square
          sx={{ borderBottom: 1, borderColor: 'divider' }}
          action={
            handleReadStatus && (
              <Button
                size="small"
                color="inherit"
                sx={{ textTransform: 'none' }}
                onClick={() =>
                  handleReadStatus().catch(() =>
                    displayToaster({
                      message: 'The Git status could not be read.',
                      severity: 'error',
                    }),
                  )
                }
              >
                Read Status Again
              </Button>
            )
          }
        >
          The Git status could not be read, so this list may be out of date.
        </Alert>
      )}

      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          px: 2.5,
          py: 2,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        {handleStageAll && handleUnstageAll && (
          <Checkbox
            size="small"
            checked={shouldStageAll}
            disabled={modifiedFiles.length <= 0 || isLocked}
            onChange={(_, value) => {
              const update = value ? handleStageAll : handleUnstageAll;
              update().catch((error) =>
                showStageError(value, 'all files', error),
              );
            }}
          />
        )}
        <Typography variant="body2" fontWeight={500} ml={0.5}>
          Stage All Changes
        </Typography>
        {modifiedFiles.length > 0 && (
          <Chip
            size="small"
            label={modifiedFiles.length}
            sx={{ ml: 1.5, height: 22, fontSize: '0.75rem' }}
          />
        )}
      </Box>

      <Table stickyHeader sx={{ width: '100%' }}>
        <TableHead
          sx={{
            '& th': {
              backgroundColor: 'background.paper',
            },
          }}
        >
          {' '}
          <TableRow>
            {handeleStageFile && handeleUnStageFile && (
              <TableCell
                sx={{
                  ...gitTableCellHeaderStyle,
                  width: projectFiles.stageWidth,
                }}
              >
                Stage
              </TableCell>
            )}
            <TableCell sx={{ ...gitTableCellHeaderStyle, width: '25%' }}>
              File Name
            </TableCell>
            <TableCell sx={{ ...gitTableCellHeaderStyle, width: '35%' }}>
              File Path
            </TableCell>
            <TableCell
              sx={{
                ...gitTableCellHeaderStyle,
                width: '20%',
                textAlign: 'center',
              }}
            >
              Status
            </TableCell>
            <TableCell
              sx={{
                ...gitTableCellHeaderStyle,
                width: '20%',
                textAlign: 'right',
              }}
            >
              Actions
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {modifiedFiles.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={5}
                align="center"
                sx={{ py: 8, borderBottom: 'none' }}
              >
                <Typography variant="body2" color="text.secondary">
                  {gettingRepoStatus
                    ? 'Loading changes...'
                    : isStatusStale
                      ? "Couldn't check for changes."
                      : 'No changes found'}
                </Typography>
              </TableCell>
            </TableRow>
          ) : (
            modifiedFiles.map((file, index) => {
              const deleted = isDeletedStatus(file.status);
              const isUntracked =
                file.status === 'untracked' || file.status === 'added';

              return (
                <TableRow
                  key={index}
                  hover
                  sx={{
                    '&:last-child td': { borderBottom: 'none' },
                    opacity: gettingRepoStatus ? 0.6 : 1,
                    transition: 'opacity 0.2s',
                  }}
                >
                  {handeleStageFile && handeleUnStageFile && (
                    <TableCell sx={{ py: 1.5 }}>
                      <Checkbox
                        size="small"
                        checked={stagedStatuses.includes(file.status)}
                        disabled={isLocked}
                        onChange={(_, value) => {
                          const update = value
                            ? handeleStageFile
                            : handeleUnStageFile;
                          update(file.name).catch((error) =>
                            showStageError(value, file.name, error),
                          );
                        }}
                      />
                    </TableCell>
                  )}

                  <TableCell sx={{ py: 1.5 }}>
                    <Typography
                      variant="body2"
                      fontWeight={500}
                      sx={{
                        textDecoration: deleted ? 'line-through' : 'none',
                        color: deleted ? 'text.secondary' : 'text.primary',
                      }}
                    >
                      {path.basename(file.name)}
                    </Typography>
                  </TableCell>

                  <TableCell sx={{ py: 1.5 }}>
                    <NoMaxWidthTooltip title={file.name}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: projectFiles.pathWidth,
                          textDecoration: deleted ? 'line-through' : 'none',
                        }}
                      >
                        {file.name}
                      </Typography>
                    </NoMaxWidthTooltip>
                  </TableCell>

                  <TableCell sx={{ py: 1.5, textAlign: 'center' }}>
                    <Stack
                      direction="row"
                      spacing={1}
                      justifyContent="center"
                      flexWrap="wrap"
                    >
                      {getStatusChip(file.status)}
                      {file.hasMergeConflict && (
                        <Chip
                          size="small"
                          label="Merge Conflict"
                          color="error"
                          onClick={() => handleNavToFile?.(file.name)}
                          sx={{ cursor: 'pointer' }}
                        />
                      )}
                    </Stack>
                  </TableCell>

                  <TableCell sx={{ py: 1.5, textAlign: 'right' }}>
                    {handleRemoveFile &&
                      handleRevertFile &&
                      file.status !== 'added_then_deleted' && (
                        <Button
                          variant="outlined"
                          size="small"
                          color={isUntracked ? 'error' : 'primary'}
                          disabled={isLocked}
                          sx={{
                            textTransform: 'none',
                            minWidth: 'auto',
                          }}
                          startIcon={
                            isUntracked ? (
                              <EditorIcon as={Trash2} />
                            ) : (
                              <EditorIcon as={RotateCcw} />
                            )
                          }
                          onClick={() =>
                            isUntracked
                              ? handleRemoveFile(file.name)
                              : handleRevertFile(file.name)
                          }
                        >
                          {isUntracked ? 'Remove' : 'Revert'}
                        </Button>
                      )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
