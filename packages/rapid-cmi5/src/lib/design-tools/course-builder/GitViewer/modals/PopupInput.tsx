import { useFileStep } from '../../../../app/leaveStep';
import { Popover, TextField, Box, Typography, Stack } from '@mui/material';
import {
  ButtonInfoField,
  ButtonInfoFormHeaderLayout,
  useToaster,
} from '@rapid-cmi5/ui';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  FileUpload,
} from '@rapid-cmi5/ui';
import { dirname } from 'path-browserify';
import { useState } from 'react';

interface PopupInputProps {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  onCreateFile: (name: string, fileData: string | Uint8Array) => Promise<void>;
  onCreateFolder: (name: string) => Promise<string>;
  type: 'file' | 'dir';
}

const PopupInput: React.FC<PopupInputProps> = ({
  anchorEl,
  onClose,
  onCreateFile,
  onCreateFolder,
  type,
}) => {
  const [name, setName] = useState('');
  const [fileFormData, setFileFormData] = useState<File | null>(null);
  const [folderFormData, setFolderFormData] = useState<File[]>([]);

  const [isFileSelected, setIsFileSelected] = useState(false);
  const [isFolderSelected, setIsFolderSelected] = useState(false);
  const ask = useFileStep();
  const displayToaster = useToaster();

  const [isSaving, setIsSaving] = useState(false);

  const resetState = () => {
    setName('');
    setFileFormData(null);
    setFolderFormData([]);
    setIsFileSelected(false);
    setIsFolderSelected(false);
    onClose();
  };
  const handleSubmit = async () => {
    if (isSaving) return;
    if (!name?.trim()) {
      displayToaster({
        autoHideDuration: 5000,
        message: 'Please enter a name for the file / folder',
        severity: 'error',
      });
      return;
    }
    setIsSaving(true);
    try {
      if (!(await ask())) return resetState();
      if (type === 'file') {
        const data =
          isFileSelected && fileFormData
            ? new Uint8Array(await fileFormData.arrayBuffer())
            : '';
        await onCreateFile(name, data);
      } else {
        const folder = await onCreateFolder(name);
        if (isFolderSelected) {
          for (const file of folderFormData) {
            const data = new Uint8Array(await file.arrayBuffer());
            await onCreateFile(`${folder}/${file.name}`, data);
          }
        }
      }
      resetState();
    } catch {
      displayToaster({
        message:
          type === 'file'
            ? 'Could not save the file.'
            : 'Could not finish saving the folder. Check its contents before retrying.',
        severity: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={isSaving ? undefined : resetState}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      PaperProps={{
        onClick: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) =>
          e.stopPropagation(),
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) =>
          e.stopPropagation(),
      }}
    >
      <Box
        sx={{
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          borderColor: '#333',
          borderStyle: 'solid',
          borderWidth: '1px',
        }}
        onClick={(e) => e.stopPropagation()} // Prevent click events from affecting the parent
        onKeyDown={(e) => e.stopPropagation()} // Prevent keydown events from affecting the parent
      >
        <Stack direction="row" sx={{ alignItems: 'center' }}>
          <Typography variant="h4">
            {type === 'file' ? 'Create File' : 'Create Folder'}
          </Typography>
          {type === 'file' && (
            <ButtonInfoField
              name="info"
              message={
                <Stack
                  direction="column"
                  sx={{
                    display: 'flex',
                    marginLeft: '8px',
                  }}
                >
                  <Typography variant="caption" sx={{ whiteSpace: 'pre' }}>
                    Create New File <br />
                    1. Enter file Name
                    <br />
                    2. Click SAVE
                    <br />
                    OR
                    <br />
                    Import Existing File <br />
                    1. Click IMPORT... and select file
                    <br />
                    2. Click SAVE
                    <br />
                    <br />
                    You can also drag and drop files from your desktop into
                    folders.
                    <br />
                  </Typography>
                </Stack>
              }
              props={{ sx: ButtonInfoFormHeaderLayout }}
              triggerOnClick={true}
            />
          )}
        </Stack>
        <TextField
          disabled={isSaving}
          autoFocus
          size="small"
          variant="outlined"
          placeholder={`Enter ${type} name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          sx={{ width: '180px' }}
        />
        <FileUpload
          buttonEmphasis={false}
          buttonTitle="Import..."
          dataCache={fileFormData ? [fileFormData] : []}
          fileTypes=".png,.txt,.json,.jpg,.zip"
          enabled={!isSaving}
          noFileSelectedMessage=""
          {...(type === 'file'
            ? {
                onFileSelected: (file: File, selected: boolean) => {
                  setIsFileSelected(selected);
                  if (file && selected) {
                    setFileFormData(file);
                    if (name === '' || name === undefined) {
                      setName(file.name);
                    }
                  }
                },
              }
            : {
                onFolderSelected: (files: File[], selected: boolean) => {
                  setIsFolderSelected(selected);
                  if (files && selected && files.length > 0) {
                    setFolderFormData(files);

                    if (name === '' || name === undefined) {
                      const firstFile = files[0];
                      const folderName = dirname(firstFile.webkitRelativePath);
                      setName(folderName);
                    }
                  }
                },
              })}
        />

        <Box
          sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}
          onClick={(e) => e.stopPropagation()} // Ensure button clicks don't affect parent
        >
          <ButtonModalCancelUi disabled={isSaving} onClick={resetState}>
            Cancel
          </ButtonModalCancelUi>
          <ButtonModalMainUi disabled={isSaving} onClick={handleSubmit}>
            {isSaving ? 'Saving…' : 'Save'}
          </ButtonModalMainUi>
        </Box>
      </Box>
    </Popover>
  );
};

export default PopupInput;
