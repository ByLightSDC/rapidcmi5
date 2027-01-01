import { Stack, Typography, Button } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { MediaFileInput } from '../../../../inputs/MediaFileInput';
import { LayoutChooser, LayoutThumbnail } from '../shared/LayoutChooser';
import { useImageDialog } from '../image/useImageDialog';
import { useCellValue } from '@mdxeditor/editor';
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
    currentPreset ??
      QUOTE_PRESETS.find(({ id }) => id === '4') ??
      QUOTE_PRESETS[0],
  );

  // Avatar File Selection
  const { handleFileSelected, selectedFiles, src, setSrc } = useImageDialog({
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

  const cancel = () => {
    pending.current = null;
    handleCancel();
  };

  return (
    <ModalDialog
      compact
      onDismiss={phase === 'saving' ? undefined : cancel}
      title="Attributed quote"
      inset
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
          cancel();
          return;
        }
        return handleApply();
      }}
    >
      <Stack gap={2}>
        <LayoutChooser
          presets={QUOTE_PRESETS}
          selected={selectedPreset}
          onSelect={setSelectedPreset}
          preview={(preset) => (
            <LayoutThumbnail
              width={220}
              height={74}
              src={`./assets/images/quotes_preset_${preset.id}.png`}
              alt=""
            />
          )}
        />
        <MediaFileInput
          label="Choose author photo"
          accept="image/*"
          files={selectedFiles}
          onChange={handleFileSelected}
        />
        {!selectedFiles?.length &&
          (src ? (
            <Button onClick={() => setSrc('')} disabled={!!phase}>
              Remove author photo
            </Button>
          ) : (
            <Typography variant="body2">No photo chosen</Typography>
          ))}
      </Stack>
    </ModalDialog>
  );
};

export default QuotesSettings;
