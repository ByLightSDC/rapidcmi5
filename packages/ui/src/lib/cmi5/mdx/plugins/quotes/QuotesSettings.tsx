import { Box, Paper, Stack, styled, Typography } from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import Grid from '@mui/material/Grid2';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useImageDialog } from '../image/useImageDialog';
import { useCellValue } from '@mdxeditor/editor';
import { ButtonModalMainUi } from '../../../../inputs/buttons/buttonsmodal';
import { ModalDialog } from '../../../../modals/ModalDialog';
import { QUOTE_PRESETS } from './constants';
import { QuotePreset } from './types';
import { useToaster } from '../../../../utility/useToaster';
import { imageUploadHandler$ } from '../image/methods';

/**
 * Modal dialog for configuring a quotes block.
 *
 * Allows the user to select a layout preset and upload an avatar image.
 * Calls `imageUploadHandler` when a new file is selected, then passes
 * the resolved src and chosen preset back via `handleSubmit`.
 *
 * @param currentAvatar - Current avatar path or URL pre-populated in the dialog.
 * @param currentPreset - The active preset to pre-select in the layout picker.
 * @param handleCancel - Called when the user dismisses the dialog without saving.
 * @param handleSubmit - Called with the chosen preset and image src on confirm.
 */
export const QuotesSettings = ({
  currentAvatar,
  currentPreset,
  handleCancel,
  handleSubmit,
}: {
  currentAvatar?: string;
  currentPreset?: QuotePreset;
  handleCancel: () => void;
  handleSubmit: (preset: QuotePreset, src: string) => void | Promise<void>;
}) => {
  const [selectedPreset, setSelectedPreset] = useState<QuotePreset>(
    currentPreset || QUOTE_PRESETS[0],
  );

  // Avatar File Selection
  const { handleFileSelected, selectedFiles, src } = useImageDialog({
    defaultSrc: currentAvatar,
  });
  const imageUploadHandler = useCellValue(imageUploadHandler$);

  const displayToaster = useToaster();
  const [phase, setPhase] = useState<'uploading' | 'saving' | null>(null);

  const pending = useRef<symbol | null>(null);

  useEffect(() => {
    setPhase(null);
    return () => {
      pending.current = null;
    };
  }, [currentAvatar, currentPreset?.id]);

  const handleApply = async () => {
    if (pending.current) return;
    const request = Symbol();
    pending.current = request;
    const file = selectedFiles?.[0];
    let uploading = Boolean(file);
    if (file) setPhase('uploading');
    try {
      const resolvedSrc = file ? await imageUploadHandler?.(file) : src;
      if (pending.current !== request || (file && !resolvedSrc)) return;
      uploading = false;
      setPhase('saving');
      await handleSubmit(selectedPreset, resolvedSrc ?? '');
    } catch {
      if (pending.current === request) {
        displayToaster({
          severity: 'error',
          message:
            uploading && file
              ? `Failed to upload ${file.name}. Please try again.`
              : 'Failed to save quotes. Please try again.',
        });
      }
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setPhase(null);
      }
    }
  };

  // Upload Image Input
  const VisuallyHiddenInput = useMemo(() => {
    return styled('input')({
      clip: 'rect(0 0 0 0)',
      clipPath: 'inset(50%)',
      height: 1,
      overflow: 'hidden',
      position: 'absolute',
      bottom: 0,
      left: 0,
      whiteSpace: 'nowrap',
      width: 1,
    });
  }, []);

  return (
    <ModalDialog
      maxWidth="sm"
      title="Quotes"
      buttons={[
        'Cancel',
        phase === 'uploading'
          ? 'Uploading...'
          : phase === 'saving'
            ? 'Saving...'
            : 'Apply',
      ]}
      disableSubmit={phase !== null}
      disableButtons={phase === 'saving'}
      dialogProps={{
        open: true,
      }}
      handleAction={(index: number) => {
        if (index === 0) {
          pending.current = null;
          handleCancel();
          return;
        }
        return handleApply();
      }}
    >
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Typography variant="subtitle1" gutterBottom>
            Select Layout
          </Typography>
          <Grid container spacing={2}>
            {QUOTE_PRESETS.map((preset) => (
              <Grid size={6} key={preset.id}>
                <Paper
                  variant={
                    selectedPreset.id === preset.id ? 'elevation' : 'outlined'
                  }
                  elevation={selectedPreset.id === preset.id ? 4 : 0}
                  sx={{
                    p: 1.5,
                    cursor: 'pointer',
                    border:
                      selectedPreset.id === preset.id
                        ? '2px solid'
                        : '1px solid',
                    borderColor:
                      selectedPreset.id === preset.id
                        ? 'primary.main'
                        : 'divider',
                    '&:hover': {
                      borderColor: 'primary.main',
                    },
                  }}
                  onClick={() => {
                    setSelectedPreset(preset);
                  }}
                >
                  <Typography
                    variant="caption"
                    align="center"
                    display="block"
                    sx={{ mb: 1, fontWeight: 'medium' }}
                  >
                    {preset.name}
                  </Typography>
                  {/* Visual preview: render equal-width mini grid boxes */}
                  <Box
                    sx={{ display: 'flex', justifyContent: 'center', gap: 0.5 }}
                  >
                    <img
                      width={220}
                      height={74}
                      src={`./assets/images/quotes_preset_${preset.id}.png`}
                      alt={`${preset.name} image`}
                    />
                  </Box>
                </Paper>
              </Grid>
            ))}
          </Grid>
          <Typography variant="subtitle1" gutterBottom>
            Select Avatar
          </Typography>
          <Stack spacing={2}>
            {/* Files upload section */}
            <Stack direction="row" spacing={2}>
              <ButtonModalMainUi
                component="label"
                role={undefined}
                tabIndex={-1}
                startIcon={<UploadFileIcon />}
              >
                Upload File
                <VisuallyHiddenInput
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelected}
                />
              </ButtonModalMainUi>
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <Typography variant="caption" align="center">
                  {selectedFiles && selectedFiles.length > 0 ? (
                    <Box component="span">
                      {Array.from(selectedFiles).map(
                        (file: File, index: number) => (
                          <span key={file.name}>
                            {file.name}
                            {index < selectedFiles.length - 1 && ', '}
                          </span>
                        ),
                      )}
                    </Box>
                  ) : (
                    currentAvatar || 'No image file chosen'
                  )}
                </Typography>
              </Box>
            </Stack>
          </Stack>
        </Stack>
      </Paper>
    </ModalDialog>
  );
};

export default QuotesSettings;
