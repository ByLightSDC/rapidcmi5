import React, { useEffect, useState } from 'react';
import { Stack } from '@mui/material';
import { insertDirective$ } from '@mdxeditor/editor';
import { usePublisher } from '@mdxeditor/gurx';
import {
  youtubeAddressError,
  youtubeVideoId,
  ModalDialog,
  TextFieldMainUi,
} from '@rapid-cmi5/ui';

interface YoutubeDialogProps {
  open: boolean;
  onClose: () => void;
  /** Runs right before the video is put in. */
  makeRoom?: () => void;
}

export const YoutubeDialog: React.FC<YoutubeDialogProps> = ({
  open,
  onClose,
  makeRoom,
}) => {
  const [input, setInput] = useState('');
  const [invalid, setInvalid] = useState(false);
  const insertDirective = usePublisher(insertDirective$);

  useEffect(() => {
    if (open) {
      setInput('');
      setInvalid(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = () => {
    const id = youtubeVideoId(input);
    if (!id) return setInvalid(true);
    makeRoom?.();
    insertDirective({
      type: 'leafDirective',
      name: 'youtube',
      attributes: { id },
    });
    onClose();
  };

  return (
    <ModalDialog
      title="Insert YouTube Video"
      inset
      buttons={['Cancel', 'Insert']}
      dialogProps={{ open: true, fullWidth: true }}
      compact
      handleAction={(index: number) => {
        if (index === 0) {
          onClose();
        } else {
          handleSubmit();
        }
      }}
    >
      <Stack spacing={2}>
        <TextFieldMainUi
          stacked
          autoFocus
          margin="dense"
          label="YouTube URL or Video ID"
          name="youtube-url"
          type="text"
          fullWidth
          value={input}
          error={invalid}
          helperText={invalid && youtubeAddressError}
          onChange={(value: string) => {
            setInvalid(false);
            setInput(value);
          }}
          infoText="Paste a YouTube URL (e.g. https://youtu.be/dQw4w9WgXcQ) or just the video ID"
        />
      </Stack>
    </ModalDialog>
  );
};
