/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/exhaustive-deps */
import { formLayout } from '../../styles/theme/forms';
import { useEffect, useRef, useState } from 'react';

/* MUI */
import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';

import { SxProps } from '@mui/system';
import {
  ButtonModalMinorUi,
  ButtonModalCancelUi,
} from '../buttons/buttonsmodal';

// Choose between folder or file upload with the onFileSelected or onFolderSelected functions
type tFileUploadProps = {
  allowDrop?: boolean;
  buttonTitle?: string;
  buttonEmphasis?: boolean;
  dataCache?: File[];
  noFileSelectedMessage?: string;
  enabled?: boolean;
  fileTypes?: string;
  isUploading?: boolean;
  percentLoaded?: number;
  sxProps?: SxProps;
  testId?: string;
  onFileSelected?: (files: File, selected: boolean, testId?: string) => void;
  onFolderSelected?: (
    files: File[],
    selected: boolean,
    testId?: string,
  ) => void;
};

export function FileUpload({
  allowDrop = false,
  dataCache,
  buttonTitle = 'Select File ...',
  buttonEmphasis = true,
  noFileSelectedMessage = 'No file selected',
  enabled = true,
  fileTypes = '.zip',
  isUploading = false,
  percentLoaded = 0,
  sxProps = {},
  testId,
  onFileSelected,
  onFolderSelected,
}: tFileUploadProps) {
  const [fileNames, setFileNames] = useState<string[]>([noFileSelectedMessage]);
  const [selectedFile, setSelectedFile] = useState<File | File[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputTestId = testId ?? 'file-upload';

  useEffect(() => {
    if (dataCache?.length) {
      handleFileSelection(dataCache);
    }
  }, [dataCache]);

  const handleFileSelection = (files: File[]) => {
    if (files === null) {
      setSelectedFile(null);
      setFileNames([noFileSelectedMessage]);
      return;
    }

    if (onFileSelected) {
      const file = files[0];
      onFileSelected(file, true, inputTestId);
      if (allowDrop) return;
      setSelectedFile(file);
      setFileNames([file.name]);
    } else if (onFolderSelected) {
      onFolderSelected(files, true, inputTestId);
      setSelectedFile(files);
      setFileNames(files.map((file) => file.name));
    }
  };

  const onFileSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length < 1) return;

    const fileArray = Array.from(files);
    if (!fileArray || fileArray.length < 1) return;

    handleFileSelection(fileArray);

    // you can extend this to handle all files if needed
    e.target.value = ''; // allow same file re-selection
  };

  const ButtonComponent = buttonEmphasis
    ? ButtonModalMinorUi
    : ButtonModalCancelUi;

  return (
    <Box
      onDragOver={
        allowDrop && enabled
          ? (event) => {
              if (event.dataTransfer.types.includes('Files')) {
                event.preventDefault();
                event.stopPropagation();
              }
            }
          : undefined
      }
      onDrop={
        allowDrop && enabled
          ? (event) => {
              if (!event.dataTransfer.files.length) return;
              event.preventDefault();
              event.stopPropagation();
              for (const file of Array.from(event.dataTransfer.files))
                handleFileSelection([file]);
            }
          : undefined
      }
      sx={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        backgroundColor: 'background.paper',
        border: 1,
        borderRadius: formLayout.fieldRadius,
        borderColor: 'text.disabled',
        maxHeight: formLayout.upload.height,
        padding: 1,
        textAlign: 'center',
        ...sxProps,
      }}
    >
      <div>
        {isUploading === true ? (
          <Box
            display="flex"
            alignItems="center"
            sx={{ minWidth: formLayout.upload.width }}
          >
            <Box width="100%" mr={1}>
              <LinearProgress variant="determinate" value={percentLoaded} />
            </Box>
            <Box minWidth={35}>
              <Typography variant="body2" color="textSecondary">
                {percentLoaded + '%'}
              </Typography>
            </Box>
          </Box>
        ) : (
          <>
            {
              <ButtonComponent
                type={!selectedFile ? 'button' : undefined}
                disabled={!enabled}
                startIcon={null}
                onClick={() => inputRef.current?.click()}
              >
                {buttonTitle}
              </ButtonComponent>
            }
            <input
              type="file"
              name="file"
              ref={inputRef}
              data-testid={inputTestId}
              id={testId && `${testId}-input`}
              accept={fileTypes}
              onChange={onFileSelection}
              style={{ display: 'none' }}
              multiple={!!onFolderSelected}
              {...(onFolderSelected
                ? {
                    webkitdirectory: 'true',
                    mozdirectory: 'true',
                    directory: 'true',
                  }
                : {})}
            />
          </>
        )}

        {allowDrop ? (
          <Typography variant="body2" color="text.secondary">
            or drop a file here
          </Typography>
        ) : (
          <Box
            sx={{
              maxHeight: formLayout.upload.namesHeight,
              overflowY: 'auto',
              marginTop: 1,
            }}
          >
            {fileNames.map((fileName, idx) => (
              <Typography
                data-testid="file-name"
                variant="body2"
                textAlign={'left'}
                sx={{ mt: 1 }}
                key={idx}
              >
                {fileName}
              </Typography>
            ))}
          </Box>
        )}
      </div>
    </Box>
  );
}
export default FileUpload;
