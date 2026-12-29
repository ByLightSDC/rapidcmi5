import React, { ChangeEvent, useEffect, useRef, useState } from 'react';

import {
  getPixels,
  getSizeHint,
  getTextAttribute,
  withAttribute,
} from '../mediaContent';
import {
  type SaveImageParameters,
  imageUploadError$,
  pendingImageDialog$,
  closeImageDialog$,
  saveImage$,
  imageDialogState$,
} from './index';

import { useCellValues, usePublisher } from '@mdxeditor/gurx';

// MUI
import {
  Box,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';

import {
  ButtonModalMainUi,
  ComboBoxSelectorUi,
  ModalDialog,
  TextFieldMainUi,
  debugLog,
} from '@rapid-cmi5/ui';

import { useMediaUploadError } from '../../../../state/course/useUploadFile';
import { useLessonAssets } from '../../../../state/course/LessonAssetsContext';

// used for uploading files
const VisuallyHiddenInput = styled('input')({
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

const IMAGE_DIR = './Assets/Images/';

/**
 * A custom Image Dialog for image settings.
 * See documentation here:
 *   https://mdxeditor.dev/editor/docs/images
 *   and the Image section here:
 *   https://mdxeditor.dev/editor/api
 * @constructor
 */
export const ImageDialog: React.FC = () => {
  // local state
  const [src, setSrc] = useState<string>('');
  const [altText, setAltText] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [linkUrl, setLinkUrl] = useState<string>('');
  const [imageStyle, setImageStyle] = useState<string>('');
  const [selectedFiles, setSelectedFiles] = useState<FileList | null>(null);
  const [fileOptions, setFileOptions] = useState<string[]>([]);
  const [width, setWidth] = useState<string>('');
  const [height, setHeight] = useState<string>('');
  const [aspectLocked, setAspectLocked] = useState<boolean>(true);
  // The natural size of the chosen image gives the ratio for the aspect lock.
  const naturalDimsRef = useRef<{ width: number; height: number } | null>(null);
  const sizeEdited = useRef(false);
  const sizeEditedForFile = useRef(false);
  // A replacement has been shown, so the size fields may hold its ratio.
  const wasReplaced = useRef(false);
  // The values that a picture needs when it has loaded.
  const form = useRef({ width, height, aspectLocked });
  useEffect(() => {
    form.current = { width, height, aspectLocked };
  }, [width, height, aspectLocked]);

  useMediaUploadError(imageUploadError$);
  const { getAllAssets, getLocalFileBlobUrl } = useLessonAssets();

  // get the state from Gurx
  const [state, pending] = useCellValues(
    imageDialogState$,
    pendingImageDialog$,
  );

  const initial = state.type === 'editing' ? state.initialValues : undefined;
  // The fields show the natural size of a picture that has no size of its own.
  const hasOwnSize = Boolean(
    (initial?.width && initial.width !== 'inherit') ||
      (initial?.height && initial.height !== 'inherit'),
  );

  // set the initial values based on if the user is inserting a new image or
  // editing an existing image
  useEffect(() => {
    if (state.type === 'editing') {
      setSrc(state.initialValues.src ? state.initialValues.src : '');
      setAltText(
        state.initialValues.altText ? state.initialValues.altText : '',
      );
      setTitle(state.initialValues.title ? state.initialValues.title : '');
      setLinkUrl(state.initialValues.href ?? '');

      setImageStyle(getTextAttribute(state.initialValues.rest, 'style'));
      setWidth(getPixels(state.initialValues.width));
      setHeight(getPixels(state.initialValues.height));
    } else {
      setSrc('');
      setAltText('');
      setTitle('');
      setLinkUrl('');
      setImageStyle('');
      setWidth('');
      setHeight('');
    }

    // clear the file regardless of the editing state
    setSelectedFiles(null);

    sizeEdited.current = false;
    wasReplaced.current = false;
    setAspectLocked(true);
  }, [state]);

  // Load the natural size of the original image, or of the image that replaces it.
  // Only the original image can open the dialog unlocked.
  useEffect(() => {
    naturalDimsRef.current = null;
    sizeEditedForFile.current = false;
    const replacement = selectedFiles?.[0];
    if (state.type !== 'editing' || (!src && !replacement)) return;
    const isOriginal = !replacement && src === (state.initialValues.src ?? '');

    const img = new Image();
    img.onload = () => {
      const natural = { width: img.naturalWidth, height: img.naturalHeight };
      // A drawing can have no size of its own.
      if (!natural.width || !natural.height) return;
      naturalDimsRef.current = natural;
      if (!isOriginal) wasReplaced.current = true;

      if (!hasOwnSize && !sizeEdited.current) {
        setWidth(String(natural.width));
        setHeight(String(natural.height));
        return;
      }
      if (wasReplaced.current) {
        // The new image keeps the width of the old one, and its own shape.
        const shown = form.current;
        if (
          shown.aspectLocked &&
          shown.width &&
          shown.height &&
          !sizeEditedForFile.current
        ) {
          const ratio = natural.height / natural.width;
          setHeight(String(Math.round(parseInt(shown.width, 10) * ratio)));
        }
        return;
      }
      const storedW = state.initialValues.width;
      const storedH = state.initialValues.height;
      if (typeof storedW === 'number' && typeof storedH === 'number') {
        // If the stored ratio differs from the natural ratio by more than 1%, the
        // user intentionally broke the aspect ratio — open the dialog unlocked.
        const naturalRatio = natural.width / natural.height;
        const storedRatio = storedW / storedH;
        if (Math.abs(naturalRatio - storedRatio) / naturalRatio > 0.01) {
          setAspectLocked(false);
        }
      }
    };

    let current = true;
    let fileUrl: string | undefined;
    if (replacement) {
      fileUrl = URL.createObjectURL(replacement);
      img.src = fileUrl;
    } else if (isOriginal) {
      img.src = state.initialValues.resolvedSrc ?? src;
    } else if (src.startsWith('http')) {
      img.src = src;
    } else {
      // The lesson assets own this URL and release it.
      getLocalFileBlobUrl(src)
        .then((url) => {
          if (current && url) img.src = url;
        })
        .catch((error) => {
          debugLog('Could not read the size of the image', error);
        });
    }
    return () => {
      current = false;
      img.onload = null;
      if (fileUrl) URL.revokeObjectURL(fileUrl);
    };
  }, [state, hasOwnSize, src, selectedFiles, getLocalFileBlobUrl]);

  // set up publishers, etc.
  const saveImage = usePublisher(saveImage$);
  const closeImageDialog = usePublisher(closeImageDialog$);

  // the user is canceling the image so close the dialog window
  const handleCancel = () => {
    closeImageDialog();
  };

  // the user is submitting the image, so insert it
  const handleSubmit = () => {
    // The natural size is only shown until the author enters a size.
    const isSizeShownOnly =
      state.type === 'editing' && !hasOwnSize && !sizeEdited.current;
    const readSize = (text: string, stored?: number | string) =>
      text && !isSizeShownOnly ? parseInt(text, 10) : getSizeHint(stored);

    const imageParams: SaveImageParameters = {
      file: selectedFiles?.length ? selectedFiles : undefined,
      src: src,
      altText: altText,
      title: title,
      rest: withAttribute(initial?.rest, 'style', imageStyle),
      width: readSize(width, initial?.width),
      height: readSize(height, initial?.height),
      href: linkUrl || undefined,
    };

    saveImage(imageParams);
  };

  // fill in the list of file options
  useEffect(() => {
    if (state.type === 'inactive') return;
    let current = true;
    setFileOptions([]);
    const initialSrc = state.type === 'editing' && state.initialValues.src;
    getAllAssets('image')
      .then((files) => {
        if (!current) return;
        const options = new Set(files);
        if (initialSrc) options.add(initialSrc.replace(IMAGE_DIR, ''));
        setFileOptions([...options]);
      })
      .catch(() => {
        // The directory may not exist until the first upload.
        if (current) setFileOptions([]);
      });

    return () => {
      current = false;
    };
  }, [getAllAssets, state]);

  // handle file selection
  const handleFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList) {
      setSelectedFiles(fileList);
      if (fileList.length > 0) {
        setAltText(fileList[0].name.replace(/\.[^/.]+$/, '')); // removes file extension
      }
    } else {
      setSelectedFiles(null);
    }
  };

  // don't open the dialog unless appropriate
  if (state.type === 'inactive') {
    return null;
  }

  // the dialog is open, so show the form
  return (
    <ModalDialog
      title={state.type === 'editing' ? 'Edit Image' : 'Insert Image'}
      disableSubmit={pending === state}
      isLoading={pending === state}
      buttons={['Cancel', state.type === 'editing' ? 'apply' : 'insert']}
      dialogProps={{
        open: true,
        fullWidth: true,
      }}
      handleAction={(index: number) => {
        if (index === 0) {
          handleCancel();
        } else {
          handleSubmit();
        }
      }}
    >
      {/*<DialogContent sx={{ paddingTop: '20px' }}>*/}
      <Stack spacing={2}>
        <Paper
          variant="outlined"
          sx={{
            p: 2,
          }}
        >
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
                  accept="image/*" // restrict to image files only
                  onChange={handleFileSelected}
                  multiple
                />
              </ButtonModalMainUi>
              <Box /* vertically center the text */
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
                    'No image file chosen'
                  )}
                </Typography>
              </Box>
            </Stack>
          </Stack>
        </Paper>

        {/* URL section */}
        <ComboBoxSelectorUi
          label="Image"
          id="image"
          options={fileOptions}
          defaultValue={src.replace(IMAGE_DIR, '')}
          showAllOptions={true}
          autocompleteProps={{
            freeSolo: true,
          }}
          onSelect={(selectionValue: string) => {
            if (selectionValue.startsWith('http')) {
              // if this is not a file system image
              setSrc(selectionValue);
            } else {
              setSrc(`${IMAGE_DIR}${selectionValue}`);
              setAltText(selectionValue.replace(/\.[^/.]+$/, '')); // removes file extension
            }
          }}
          infoText={`Specify URL or choose from uploaded files. Images that appear here can be found in Project Files. Expand the lesson folder and look for 'Assets/Images'.`}
        />

        {/* Alt section */}
        <TextFieldMainUi
          margin="dense"
          label="Alt Text"
          name="alt-text"
          type="text"
          fullWidth
          value={altText}
          onChange={(textValue: string) => setAltText(textValue)}
          infoText={'Text to display when image is not visible'}
        />

        {/* Title section */}
        <TextFieldMainUi
          autoFocus
          margin="dense"
          label="Title"
          name="image-title"
          type="text"
          fullWidth
          value={title}
          onChange={(textValue: string) => setTitle(textValue)}
          infoText={'Image Tooltip Text'}
        />

        {/* Link URL section */}
        <TextFieldMainUi
          margin="dense"
          label="Link URL"
          type="url"
          fullWidth
          value={linkUrl}
          onChange={(textValue: string) => setLinkUrl(textValue)}
          placeholder="https://example.com"
          infoText={'Optional URL to navigate to when image is clicked'}
        />

        {/* Width/Height section */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
            <TextFieldMainUi
              margin="dense"
              label="Width (px)"
              name="image-width"
              type="number"
              fullWidth
              value={width}
              placeholder={getSizeHint(initial?.width)}
              onChange={(textValue: string) => {
                sizeEdited.current = true;
                sizeEditedForFile.current = true;
                setWidth(textValue);
                if (
                  aspectLocked &&
                  naturalDimsRef.current &&
                  textValue !== ''
                ) {
                  const ratio =
                    naturalDimsRef.current.height /
                    naturalDimsRef.current.width;
                  const computed = Math.round(parseInt(textValue, 10) * ratio);
                  setHeight(isNaN(computed) ? '' : String(computed));
                }
              }}
              infoText={'Optional image width in pixels'}
            />
          </Box>
          <Tooltip
            title={aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
          >
            <IconButton
              size="small"
              onClick={() => setAspectLocked((prev) => !prev)}
              color={aspectLocked ? 'primary' : 'default'}
              aria-label={
                aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'
              }
              sx={{ mt: '4px', flexShrink: 0 }}
            >
              {aspectLocked ? (
                <LockIcon fontSize="small" />
              ) : (
                <LockOpenIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
          <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
            <TextFieldMainUi
              margin="dense"
              label="Height (px)"
              name="image-height"
              type="number"
              fullWidth
              value={height}
              placeholder={getSizeHint(initial?.height)}
              onChange={(textValue: string) => {
                sizeEdited.current = true;
                sizeEditedForFile.current = true;
                setHeight(textValue);
                if (
                  aspectLocked &&
                  naturalDimsRef.current &&
                  textValue !== ''
                ) {
                  const ratio =
                    naturalDimsRef.current.width /
                    naturalDimsRef.current.height;
                  const computed = Math.round(parseInt(textValue, 10) * ratio);
                  setWidth(isNaN(computed) ? '' : String(computed));
                }
              }}
              infoText={'Optional image height in pixels'}
            />
          </Box>
        </Box>
      </Stack>
    </ModalDialog>
  );
};
