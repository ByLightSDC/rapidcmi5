import { useRef, type ChangeEventHandler } from 'react';
import { Stack, Typography } from '@mui/material';
import { ButtonModalMinorUi } from './buttons/buttonsmodal';
import { controlSizes } from '../styles/theme/controls';
import { Upload } from 'lucide-react';

interface MediaFileInputProps {
  label: string;
  accept: string;
  files: FileList | null;
  multiple?: boolean;
  autoFocus?: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
}

/** Retain the original file list for the media uploader until Apply. */
export function MediaFileInput({
  label,
  accept,
  files,
  multiple,
  autoFocus,
  onChange,
}: MediaFileInputProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Stack spacing={1} alignItems="flex-start">
      <ButtonModalMinorUi
        data-dialog-focus={autoFocus}
        autoFocus={autoFocus}
        type="button"
        onClick={() => input.current?.click()}
        startIcon={<Upload size={controlSizes.icon} />}
      >
        {label}
      </ButtonModalMinorUi>
      <input
        hidden
        ref={input}
        aria-label={label}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={onChange}
      />
      {files && files.length > 0 && (
        <Typography
          variant="body2"
          role="status"
          sx={{ overflowWrap: 'anywhere' }}
        >
          {Array.from(files, (file) => file.name).join(', ')}
        </Typography>
      )}
    </Stack>
  );
}
