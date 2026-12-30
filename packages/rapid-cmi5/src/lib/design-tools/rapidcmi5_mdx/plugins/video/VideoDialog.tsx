import React, { ChangeEvent, useEffect, useState } from 'react';

import {
  getPixels,
  getSizeHint,
  getTextAttribute,
  withAttribute,
} from '../mediaContent';
import {
  type SaveVideoParameters,
  videoUploadError$,
  pendingVideoDialog$,
  closeVideoDialog$,
  saveVideo$,
  videoDialogState$,
  videoFilePath$,
} from './index';

import { useCellValues, usePublisher } from '@mdxeditor/gurx';

// MUI
import { FormControlLabel, Stack, Switch } from '@mui/material';
import Grid from '@mui/material/Grid2';

import {
  ComboBoxSelectorUi,
  debugLogError,
  ModalDialog,
  TextFieldMainUi,
  ViewExpander,
  MediaFileInput,
} from '@rapid-cmi5/ui';
import { useMediaUploadError } from '../../../../state/course/useUploadFile';
import { useLessonAssets } from '../../../../state/course/LessonAssetsContext';

const VIDEO_DIR = './Assets/Videos/';

/**
 * A custom Video Dialog for video settings.
 * @constructor
 */
export const VideoDialog: React.FC = () => {
  // local state
  const [src, setSrc] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [videoStyle, setVideoStyle] = useState<string>('');
  const [selectedFiles, setSelectedFiles] = useState<FileList | null>(null);
  const [fileOptions, setFileOptions] = useState<string[]>([]);
  const [width, setWidth] = useState<string>('');
  const [height, setHeight] = useState<string>('');
  const [autoplay, setAutoplay] = useState<boolean>(false);
  useMediaUploadError(videoUploadError$);
  const { getAllAssets } = useLessonAssets();
  const [captionSrc, setCaptionSrc] = useState<string>('');
  const [selectedCaptionFiles, setSelectedCaptionFiles] =
    useState<FileList | null>(null);
  const [captionFileOptions, setCaptionFileOptions] = useState<string[]>([]);
  const [dialogOpenCount, setDialogOpenCount] = useState(0);

  // get the state from Gurx
  const [state, videoFilePath, pending] = useCellValues(
    videoDialogState$,
    videoFilePath$,
    pendingVideoDialog$,
  );

  const initial = state.type === 'editing' ? state.initialValues : undefined;

  // set the initial values based on if the user is inserting a new video or
  // editing an existing video
  useEffect(() => {
    if (state.type === 'editing') {
      setSrc(state.initialValues.src ? state.initialValues.src : '');
      setTitle(state.initialValues.title ? state.initialValues.title : '');

      setVideoStyle(getTextAttribute(state.initialValues.rest, 'style'));
      setWidth(getPixels(state.initialValues.width));
      setHeight(getPixels(state.initialValues.height));
      setAutoplay(state.initialValues.autoplay ?? false);
      setCaptionSrc(state.initialValues.captionSrc ?? '');
      setDialogOpenCount((c) => c + 1);
    } else {
      setSrc('');
      setTitle('');
      setVideoStyle('');
      setWidth('');
      setHeight('');
      setAutoplay(false);
      setCaptionSrc('');
      setDialogOpenCount((c) => c + 1);
    }

    // clear the files regardless of the editing state
    setSelectedFiles(null);
    setSelectedCaptionFiles(null);
  }, [state]);

  // set up publishers, etc.
  const saveVideo = usePublisher(saveVideo$);
  const closeVideoDialog = usePublisher(closeVideoDialog$);

  // the user is canceling the video so close the dialog window
  const handleCancel = () => {
    closeVideoDialog();
  };

  // while typing, allow decimals through (rounded on blur below) but
  // silently ignore negative/non-numeric entries - the field keeps its
  // last valid value instead of storing a bad one
  const ensureNonNegativeValueChangeHandler =
    (setValue: (value: string) => void) => (textValue: string) => {
      if (textValue === '' || Number(textValue) >= 0) {
        setValue(textValue);
      }
    };

  // rounds to the nearest whole number (0.5 -> 1, 6.8 -> 7) since
  // width/height are pixel values; returns undefined if it rounds to <= 0
  const roundToPositiveInteger = (value: string): number | undefined => {
    if (value === '') {
      return undefined;
    }
    const rounded = Math.round(Number(value));
    return rounded > 0 ? rounded : undefined;
  };

  // on blur, snap the field itself to the rounded value so the user sees
  // what will actually be submitted
  const roundToPositiveIntegerOnBlur =
    (currentValue: string, setValue: (value: string) => void) => () => {
      if (currentValue === '') {
        return;
      }
      const rounded = roundToPositiveInteger(currentValue);
      setValue(rounded !== undefined ? String(rounded) : '');
    };

  // the user is submitting the video, so insert it
  const handleSubmit = () => {
    const videoParams: SaveVideoParameters = {
      file: selectedFiles ?? undefined,
      src: src,
      title: title,
      rest: withAttribute(initial?.rest, 'style', videoStyle),
      width: roundToPositiveInteger(width) ?? getSizeHint(initial?.width),
      height: roundToPositiveInteger(height) ?? getSizeHint(initial?.height),
      autoplay: autoplay,
      captionSrc: captionSrc || undefined,
      captionFile: selectedCaptionFiles ?? undefined,
    };

    saveVideo(videoParams);
  };

  // fill in the list of file options
  useEffect(() => {
    let cancelled = false;
    async function fetchData() {
      try {
        const files = await getAllAssets('video');
        // add the current source value
        if (state.type === 'editing' && state.initialValues.src) {
          files.push(state.initialValues.src.replace(VIDEO_DIR, ''));
        }

        // ensure unique
        const videoFiles = [...new Set(files)];
        if (!cancelled) setFileOptions(videoFiles);
      } catch (error) {
        // Directory doesn't exist yet - this is okay, it will be created when first video is uploaded
        if (!cancelled) setFileOptions([]);
      }
    }

    fetchData().catch((err) => {
      debugLogError(`Could not fetch video data ${err}`);
    });
    return () => {
      cancelled = true;
    };
  }, [src, state, getAllAssets]);

  // fetch available .vtt caption files from the same video directory
  useEffect(() => {
    let cancelled = false;
    async function fetchCaptionFiles() {
      try {
        const files = await getAllAssets('video');

        if (state.type === 'editing' && state.initialValues.captionSrc) {
          files.push(state.initialValues.captionSrc.replace(VIDEO_DIR, ''));
        }

        // ensure files are unique
        const vttFiles = [
          ...new Set(files.filter((name) => name.endsWith('.vtt'))),
        ];

        if (!cancelled) setCaptionFileOptions(vttFiles);
      } catch {
        if (!cancelled) setCaptionFileOptions([]);
      }
    }

    fetchCaptionFiles().catch((err) => {
      debugLogError(`Could not fetch video caption data ${err}`);
    });
    return () => {
      cancelled = true;
    };
  }, [videoFilePath, state, getAllAssets]);

  // handle file selection
  const handleFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList) {
      setSelectedFiles(fileList);
      if (fileList.length > 0) {
        setTitle(fileList[0].name.replace(/\.[^/.]+$/, '')); // removes file extension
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
      compact
      inset
      title={state.type === 'editing' ? 'Video settings' : 'Insert video'}
      onDismiss={pending === state ? undefined : handleCancel}
      disableSubmit={pending === state}
      isLoading={pending === state}
      buttons={['Cancel', state.type === 'editing' ? 'Apply' : 'Insert video']}
      dialogProps={{
        open: true,
        fullWidth: true,
        onClose: pending === state ? undefined : handleCancel,
      }}
      handleAction={(index: number) => {
        if (index === 0) {
          handleCancel();
        } else {
          handleSubmit();
        }
      }}
    >
      <Grid
        container
        columnSpacing={1}
        alignItems="center"
        sx={{ width: '100%' }}
      >
        <Grid size={12} sx={{ mb: 1 }}>
          <Stack spacing={2}>
            <MediaFileInput
              label={
                state.type === 'editing'
                  ? 'Replace video'
                  : 'Choose local video'
              }
              files={selectedFiles}
              accept="video/*"
              onChange={handleFileSelected}
            />
            {/* URL section */}
            <ComboBoxSelectorUi
              label="Video"
              id="video"
              options={fileOptions}
              defaultValue={src.replace(VIDEO_DIR, '')}
              showAllOptions={true}
              autocompleteProps={{
                freeSolo: true,
              }}
              onSelect={(selectionValue: string) => {
                if (selectionValue.startsWith('http')) {
                  // if this is not a file system video
                  setSrc(selectionValue);
                } else {
                  setSrc(`${VIDEO_DIR}${selectionValue}`);
                  setTitle(selectionValue.replace(/\.[^/.]+$/, '')); // removes file extension
                }
              }}
              infoText={`Specify URL or choose from uploaded files. Videos that appear here can be found in Project Files. Expand the lesson folder and look for 'Assets/Videos'.`}
            />
          </Stack>
        </Grid>

        {/* Autoplay section */}
        <Grid size={12}>
          <FormControlLabel
            control={
              <Switch
                checked={autoplay}
                onChange={(e) => setAutoplay(e.target.checked)}
                name="video-autoplay"
              />
            }
            label="Autoplay"
          />
        </Grid>
        {/* Width/Height section */}

        <Grid size={6}>
          <TextFieldMainUi
            stacked
            isClearable={false}
            margin="dense"
            label="Width (px)"
            name="video-width"
            type="number"
            inputProps={{ min: 1 }}
            forceNumberAsInteger={false}
            value={width}
            placeholder={getSizeHint(initial?.width)}
            onChange={ensureNonNegativeValueChangeHandler(setWidth)}
            onBlur={roundToPositiveIntegerOnBlur(width, setWidth)}
            infoText={'Optional video width in pixels'}
          />
        </Grid>
        <Grid size={6}>
          <TextFieldMainUi
            stacked
            isClearable={false}
            margin="dense"
            label="Height (px)"
            name="video-height"
            type="number"
            inputProps={{ min: 1 }}
            forceNumberAsInteger={false}
            value={height}
            placeholder={getSizeHint(initial?.height)}
            onChange={ensureNonNegativeValueChangeHandler(setHeight)}
            onBlur={roundToPositiveIntegerOnBlur(height, setHeight)}
            infoText={'Optional video height in pixels'}
          />
        </Grid>

        {/* Captions section */}
        <Grid size={12} sx={{ mt: 2 }}>
          <ViewExpander
            title="Captions and title"
            titleVariant="body1"
            defaultIsExpanded={Boolean(initial?.captionSrc)}
          >
            <Stack spacing={2}>
              <MediaFileInput
                label="Choose captions"
                files={selectedCaptionFiles}
                accept=".vtt"
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const fileList = e.target.files;
                  if (fileList && fileList.length > 0) {
                    setSelectedCaptionFiles(fileList);
                    setCaptionSrc(`${VIDEO_DIR}${fileList[0].name}`);
                  } else {
                    setSelectedCaptionFiles(null);
                  }
                }}
              />

              <ComboBoxSelectorUi
                key={dialogOpenCount}
                label="Captions File (.vtt)"
                id="caption-src"
                options={captionFileOptions}
                defaultValue={captionSrc.replace(VIDEO_DIR, '')}
                showAllOptions={true}
                autocompleteProps={{
                  freeSolo: true,
                }}
                onSelect={(selectionValue: string) => {
                  if (!selectionValue) {
                    setCaptionSrc('');
                  } else if (
                    selectionValue.startsWith('http') ||
                    selectionValue.startsWith('./')
                  ) {
                    setCaptionSrc(selectionValue);
                  } else {
                    setCaptionSrc(`${VIDEO_DIR}${selectionValue}`);
                  }
                }}
                infoText="Select or specify a WebVTT (.vtt) caption file for accessibility."
              />

              {/* Title section */}
              <TextFieldMainUi
                stacked
                isClearable={false}
                autoFocus
                margin="dense"
                label="Tooltip text"
                name="video-title"
                type="text"
                fullWidth
                value={title}
                onChange={(textValue: string) => setTitle(textValue)}
                //infoText={'Video Tooltip Text'}
              />
            </Stack>
          </ViewExpander>
        </Grid>
        {/* Style section */}
        <Grid size={12} sx={{ mt: 2 }}>
          <TextFieldMainUi
            stacked
            isClearable={false}
            margin="dense"
            label="Styles"
            name="video-styles"
            type="text"
            fullWidth
            value={videoStyle}
            onChange={(textValue: string) => setVideoStyle(textValue)}
            infoText="Inline styles Ex. border-radius:8px;"
          />
        </Grid>
      </Grid>
    </ModalDialog>
  );
};
