import React, { ChangeEvent, useEffect, useState } from 'react';

import { getTextAttribute, withAttribute } from '../mediaContent';
import {
  type SaveAudioParameters,
  audioUploadError$,
  pendingAudioDialog$,
  closeAudioDialog$,
  saveAudio$,
  audioDialogState$,
  audioFilePath$,
} from './index';

import { useCellValues, usePublisher } from '@mdxeditor/gurx';

// MUI
import { FormControlLabel, Stack, Switch } from '@mui/material';

import {
  ComboBoxSelectorUi,
  debugLogError,
  ModalDialog,
  TextFieldMainUi,
  MediaFileInput,
} from '@rapid-cmi5/ui';
import { useMediaUploadError } from '../../../../state/course/useUploadFile';
import { useLessonAssets } from '../../../../state/course/LessonAssetsContext';

const AUDIO_DIR = './Assets/Audio/';

/**
 * A custom Audio Dialog for audio settings.
 * @constructor
 */
export const AudioDialog: React.FC = () => {
  // local state
  const [src, setSrc] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [audioStyle, setAudioStyle] = useState<string>('');
  const [selectedFiles, setSelectedFiles] = useState<FileList | null>(null);
  const [fileOptions, setFileOptions] = useState<string[]>([]);
  const [autoplay, setAutoplay] = useState<boolean>(false);

  useMediaUploadError(audioUploadError$);
  const { getAllAssets } = useLessonAssets();
  const [captionSrc, setCaptionSrc] = useState<string>('');
  const [selectedCaptionFiles, setSelectedCaptionFiles] =
    useState<FileList | null>(null);
  const [captionFileOptions, setCaptionFileOptions] = useState<string[]>([]);

  // get the state from Gurx
  const [state, audioFilePath, pending] = useCellValues(
    audioDialogState$,
    audioFilePath$,
    pendingAudioDialog$,
  );

  // set the initial values based on if the user is inserting a new audio or
  // editing an existing audio
  useEffect(() => {
    if (state.type === 'editing') {
      setSrc(state.initialValues.src ? state.initialValues.src : '');
      setTitle(state.initialValues.title ? state.initialValues.title : '');

      setAudioStyle(getTextAttribute(state.initialValues.rest, 'style'));
      setAutoplay(state.initialValues.autoplay ?? false);
      setCaptionSrc(state.initialValues.captionSrc ?? '');
    } else {
      setSrc('');
      setTitle('');
      setAudioStyle('');
      setAutoplay(false);
      setCaptionSrc('');
    }

    // clear files regardless of editing state
    setSelectedFiles(null);
    setSelectedCaptionFiles(null);
  }, [state]);

  // set up publishers, etc.
  const saveAudio = usePublisher(saveAudio$);
  const closeAudioDialog = usePublisher(closeAudioDialog$);

  // the user is canceling the audio so close the dialog window
  const handleCancel = () => {
    closeAudioDialog();
  };

  // the user is submitting the audio, so insert it
  const handleSubmit = () => {
    const rest =
      state.type === 'editing' ? state.initialValues.rest : undefined;

    const audioParams: SaveAudioParameters = {
      file: selectedFiles ?? undefined,
      src: src,
      title: title,
      rest: withAttribute(rest, 'style', audioStyle),
      autoplay: autoplay,
      // Single caption file (`.vtt` or `.txt`); newly uploaded file takes
      // precedence over an existing path in the save handler.
      captionSrc: captionSrc || undefined,
      captionFile: selectedCaptionFiles ?? undefined,
    };

    saveAudio(audioParams);
  };

  // fill in the list of file options
  useEffect(() => {
    let cancelled = false;
    const path = audioFilePath;

    async function fetchData() {
      try {
        // add the current source value
        const files = await getAllAssets('audio');

        if (state.type === 'editing' && state.initialValues.src) {
          files.push(state.initialValues.src.replace(AUDIO_DIR, ''));
        }
        // ensure unique
        const audioFiles = [...new Set(files)];

        if (!cancelled) setFileOptions(audioFiles);
      } catch (error) {
        // Directory doesn't exist yet - this is okay, it will be created when first audio is uploaded
        console.debug('Audio directory does not exist yet:', path);
        if (!cancelled) setFileOptions([]);
      }
    }

    fetchData().catch((err) => {
      debugLogError(`Could not fetch audio data ${err}`);
    });
    return () => {
      cancelled = true;
    };
  }, [audioFilePath, src, state, getAllAssets]);

  // fetch available caption files (.vtt or .txt) from the audio directory
  useEffect(() => {
    let cancelled = false;
    async function fetchCaptionFiles() {
      try {
        const files = await getAllAssets('audio');

        if (state.type === 'editing' && state.initialValues.captionSrc) {
          files.push(state.initialValues.captionSrc.replace(AUDIO_DIR, ''));
        }

        const captionOptions = [
          ...new Set(
            files.filter(
              (fileName) =>
                fileName.endsWith('.vtt') || fileName.endsWith('.txt'),
            ),
          ),
        ];

        if (!cancelled) setCaptionFileOptions(captionOptions);
      } catch {
        if (!cancelled) setCaptionFileOptions([]);
      }
    }

    void fetchCaptionFiles();
    return () => {
      cancelled = true;
    };
  }, [audioFilePath, state, getAllAssets]);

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

  const handleCaptionFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList && fileList.length > 0) {
      setSelectedCaptionFiles(fileList);
      setCaptionSrc(`${AUDIO_DIR}${fileList[0].name}`);
    } else {
      setSelectedCaptionFiles(null);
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
      sxProps={{ px: { xs: 1, sm: 'var(--rc-page-pad)' } }}
      title={state.type === 'editing' ? 'Audio settings' : 'Insert audio'}
      onDismiss={pending === state ? undefined : handleCancel}
      disableSubmit={pending === state}
      isLoading={pending === state}
      buttons={['Cancel', state.type === 'editing' ? 'Apply' : 'Insert audio']}
      dialogProps={{
        open: true,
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
      <Stack spacing={2}>
        <MediaFileInput
          label={
            state.type === 'editing' ? 'Replace audio' : 'Choose local audio'
          }
          files={selectedFiles}
          accept="audio/*"
          onChange={handleFileSelected}
        />

        {/* URL section */}
        <ComboBoxSelectorUi
          label="Audio"
          id="audio"
          options={fileOptions}
          defaultValue={src.replace(AUDIO_DIR, '')}
          showAllOptions={true}
          autocompleteProps={{
            freeSolo: true,
          }}
          onSelect={(selectionValue: string) => {
            if (selectionValue.startsWith('http')) {
              // if this is not a file system audio
              setSrc(selectionValue);
            } else {
              setSrc(`${AUDIO_DIR}${selectionValue}`);
              setTitle(selectionValue.replace(/\.[^/.]+$/, '')); // removes file extension
            }
          }}
          infoText={`Specify URL or choose from uploaded files. Audio files that appear here can be found in Project Files. Expand the lesson folder and look for 'Assets/Audio'.`}
        />

        {/* Title section */}
        <TextFieldMainUi
          stacked
          isClearable={false}
          autoFocus
          margin="dense"
          label="Title"
          name="audio-title"
          type="text"
          fullWidth
          value={title}
          onChange={(textValue: string) => setTitle(textValue)}
          infoText={'Audio Tooltip Text'}
        />

        {/* Style section */}
        <TextFieldMainUi
          stacked
          isClearable={false}
          margin="dense"
          label="Styles"
          name="audio-styles"
          type="text"
          fullWidth
          value={audioStyle}
          onChange={(textValue: string) => setAudioStyle(textValue)}
          infoText="Inline styles Ex. border-radius:8px;"
        />

        <Stack spacing={2}>
          <MediaFileInput
            label="Choose transcript"
            accept=".vtt,.txt"
            onChange={handleCaptionFileSelected}
            files={selectedCaptionFiles}
          />
          <ComboBoxSelectorUi
            label="Transcript or captions"
            id="audio-caption"
            options={captionFileOptions}
            defaultValue={captionSrc.replace(AUDIO_DIR, '')}
            showAllOptions={true}
            autocompleteProps={{ freeSolo: true }}
            onSelect={(selectionValue: string) => {
              if (!selectionValue) {
                setCaptionSrc('');
              } else if (selectionValue.startsWith('http')) {
                setCaptionSrc(selectionValue);
              } else {
                setCaptionSrc(`${AUDIO_DIR}${selectionValue}`);
              }
            }}
            infoText="Associate a transcript file with this audio. A timed WebVTT (.vtt) file shows a clickable, highlighted transcript; a plain-text (.txt) file shows a static transcript. Either way it appears below the audio player."
          />
        </Stack>

        {/* Autoplay section */}
        <FormControlLabel
          control={
            <Switch
              checked={autoplay}
              onChange={(e) => setAutoplay(e.target.checked)}
              name="audio-autoplay"
            />
          }
          label="Autoplay"
        />
      </Stack>
    </ModalDialog>
  );
};
