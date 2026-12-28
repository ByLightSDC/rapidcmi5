import React, { ChangeEvent, useEffect, useRef, useState } from 'react';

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

export function mergeImageAttributes(
  rest: SaveImageParameters['rest'],
  style: string,
) {
  const attributes = (rest ?? []).filter(
    (attr) => attr.type !== 'mdxJsxAttribute' || attr.name !== 'style',
  );
  if (style !== '') {
    attributes.push({ type: 'mdxJsxAttribute', name: 'style', value: style });
  }
  return attributes;
}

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

  useMediaUploadError(imageUploadError$);
  const { getAllAssets, getLocalFileBlobUrl } = useLessonAssets();

  // get the state from Gurx
  const [state, pending] = useCellValues(
    imageDialogState$,
    pendingImageDialog$,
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

      setImageStyle('');
      // If the image has no stored px dimensions, we'll populate from natural dims
      // once the image loads (see effect below). Set empty for now.
      const storedWidth =
        typeof state.initialValues.width === 'number'
          ? state.initialValues.width.toString()
          : '';
      const storedHeight =
        typeof state.initialValues.height === 'number'
          ? state.initialValues.height.toString()
          : '';
      setWidth(storedWidth);
      setHeight(storedHeight);
      const styleAttribute = state.initialValues.rest?.find(
        (attribute) =>
          attribute.type === 'mdxJsxAttribute' && attribute.name === 'style',
      );
      if (typeof styleAttribute?.value === 'string') {
        setImageStyle(styleAttribute.value);
      }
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
    setAspectLocked(true);
  }, [state]);

  // Load the natural size of the original image, or of the image that replaces it.
  // Only the original image can fill empty size fields or open the dialog unlocked.
  useEffect(() => {
    naturalDimsRef.current = null;
    const replacement = selectedFiles?.[0];
    if (state.type !== 'editing' || (!src && !replacement)) return;
    const isOriginal = !replacement && src === (state.initialValues.src ?? '');

    const img = new Image();
    img.onload = () => {
      naturalDimsRef.current = {
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
      if (!isOriginal) return;
      const storedW = state.initialValues.width;
      const storedH = state.initialValues.height;
      if (typeof storedW === 'number' && typeof storedH === 'number') {
        // If the stored ratio differs from the natural ratio by more than 1%, the
        // user intentionally broke the aspect ratio — open the dialog unlocked.
        const naturalRatio = img.naturalWidth / img.naturalHeight;
        const storedRatio = storedW / storedH;
        if (Math.abs(naturalRatio - storedRatio) / naturalRatio > 0.01) {
          setAspectLocked(false);
        }
      } else if (
        !sizeEdited.current &&
        typeof storedW !== 'number' &&
        typeof storedH !== 'number'
      ) {
        setWidth(String(img.naturalWidth));
        setHeight(String(img.naturalHeight));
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
  }, [state, src, selectedFiles, getLocalFileBlobUrl]);

  // set up publishers, etc.
  const saveImage = usePublisher(saveImage$);
  const closeImageDialog = usePublisher(closeImageDialog$);

  // the user is canceling the image so close the dialog window
  const handleCancel = () => {
    closeImageDialog();
  };

  // the user is submitting the image, so insert it
  const handleSubmit = () => {
    const rest =
      state.type === 'editing' ? state.initialValues.rest : undefined;

    const imageParams: SaveImageParameters = {
      file: selectedFiles?.length ? selectedFiles : undefined,
      src: src,
      altText: altText,
      title: title,
      rest: mergeImageAttributes(rest, imageStyle),
      width: width ? parseInt(width, 10) : undefined,
      height: height ? parseInt(height, 10) : undefined,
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
              onChange={(textValue: string) => {
                sizeEdited.current = true;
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
              onChange={(textValue: string) => {
                sizeEdited.current = true;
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
