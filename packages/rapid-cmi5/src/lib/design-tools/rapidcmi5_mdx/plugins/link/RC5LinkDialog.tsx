import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import React, { useEffect, useRef } from 'react';
import {
  activeEditor$,
  currentSelection$,
  onWindowChange$,
  useCellValues,
  usePublisher,
  viewMode$,
} from '@mdxeditor/editor';

import { Controller, useForm } from 'react-hook-form';
import {
  cancelLinkEdit$,
  EditLinkDialog,
  linkDialogState$,
  PreviewLinkDialog,
  removeLink$,
  switchFromPreviewToLinkEdit$,
  updateLink$,
} from '../link-dialog/index';

/* MUI */
import Stack from '@mui/material/Stack';
import Popper from '@mui/material/Popper';

import { $setSelection } from 'lexical';
import { useClickOutside } from './useClickOutside';
import RC5LinkEditor from './RC5LinkEditor';
import { useSelector } from 'react-redux';
import {
  editorInPlayback$,
  debugLog,
  ButtonModalCancelUi,
  ButtonModalMainUi,
  TextFieldMainUi,
  ModalDialog,
} from '@rapid-cmi5/ui';
import { currentSlideNum } from '../../../../state/store/courseBuilderReducer';

/**
 * Dialog for previewing and editing links in MdxEditor
 * @returns
 */
export const RC5LinkDialog: React.FC = () => {
  const [
    activeEditor,
    linkDialogState,
    isPlayback,
    currentSelection,
    viewMode,
  ] = useCellValues(
    activeEditor$,
    linkDialogState$,
    editorInPlayback$,
    currentSelection$,
    viewMode$,
  );
  const currentSlideIndex = useSelector(currentSlideNum); //would be better to detect lexical refresh
  const publishWindowChange = usePublisher(onWindowChange$);
  const updateLinkDialogState = usePublisher(linkDialogState$);
  const updateLink = usePublisher(updateLink$);
  const cancelLinkEdit = usePublisher(cancelLinkEdit$);
  const switchFromPreviewToLinkEdit = usePublisher(
    switchFromPreviewToLinkEdit$,
  );
  const removeLink = usePublisher(removeLink$);

  const ref = useRef<HTMLDivElement>(null);
  const mouseDownRef = useRef<number>(-1);

  const secondsSincePreviewTrigger = useRef<number>(0);

  const theURL = linkDialogState?.type === 'preview' ? linkDialogState.url : '';
  const urlIsExternal =
    linkDialogState?.type === 'preview' &&
    /^https?:/i.test(theURL.trim()) &&
    isSlideAddress(theURL);

  const onEditLink = () => {
    activeEditor?.update(() => {
      $setSelection(null);
      switchFromPreviewToLinkEdit();
    });
  };

  const onRemoveLink = () => {
    activeEditor?.update(() => {
      removeLink();
    });
  };

  /**
   * Open link in playback mode
   * Resets dialog state back to inactive
   */
  const onClickPlaybackLink = () => {
    if (linkDialogState?.type === 'preview') {
      const theURL = (linkDialogState as PreviewLinkDialog).url;
      if (isPlayback && theURL && urlIsExternal) {
        updateLinkDialogState({
          type: 'inactive',
        });
        window.open(theURL, '_blank', 'noreferrer');
      }
    }
  };

  /**
   * Handle click outside of popper
   * ignore if preview was triggered recently
   */
  const onClickOutside = () => {
    const elapsed = Date.now() - secondsSincePreviewTrigger.current;
    if (linkDialogState?.type === 'preview') {
      if (elapsed > 1200) {
        debugLog('click away - hide popper');
        updateLinkDialogState({
          type: 'inactive',
        });
      }
    }
  };

  const onMouseDownWindow = (evt: MouseEvent) => {
    mouseDownRef.current = evt.clientX;
  };

  //detect click outside popper
  useClickOutside(ref, onClickOutside);

  /**
   * UE recalcutes bounds of selected link
   * not perfect by any means
   */
  useEffect(() => {
    const update = () => {
      activeEditor?.getEditorState().read(() => {
        publishWindowChange(true);
      });
    };

    window.addEventListener('resize', update);
    window.addEventListener('scroll', update);
    window.addEventListener('mousedown', onMouseDownWindow);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
      window.removeEventListener('mousedown', onMouseDownWindow);
    };
  }, [activeEditor, publishWindowChange]);

  /**
   * UE sets a timer when preview mode is triggered for a new selection
   */
  useEffect(() => {
    secondsSincePreviewTrigger.current = Date.now();
  }, [currentSelection]);

  /** UE set linkDialogState to inactive
   * this addresses a bug due to lexical focusing last element in the view
   * focusing a link triggers linkDialogState active
   * which causes the link display to appear
   */
  useEffect(() => {
    debugLog('set link state to inactive');
    const timer = setTimeout(() => {
      updateLinkDialogState({ type: 'inactive' });
    }, 100);
    return () => clearTimeout(timer);
  }, [viewMode, updateLinkDialogState, currentSlideIndex]);

  //nothing to display

  if (linkDialogState.type === 'inactive') return null;

  //text selection rect for positioning popper
  const theRect = linkDialogState.rectangle;

  /**
   * Virtual element for positioning MUI Popper
   */
  const virtualElement = {
    getBoundingClientRect: (): DOMRect => ({
      top: theRect.top,
      left: mouseDownRef.current - 20, //theRect.left,
      bottom: theRect.top + 100,
      right: theRect.left + 400,
      width: 0,
      height: 0,
      x: theRect.left,
      y: theRect.top,
      toJSON: () => {
        return false;
      },
    }),
  };

  return (
    <>
      {linkDialogState.type === 'edit' && (
        <LinkForm
          initial={linkDialogState}
          onSave={updateLink}
          onCancel={() => cancelLinkEdit()}
        />
      )}
      {/* preview link */}
      <RC5LinkEditor
        isOpen={linkDialogState.type === 'preview' && !isPlayback}
        onEditLink={onEditLink}
        onRemoveLink={onRemoveLink}
        linkNodeKey={linkDialogState.linkNodeKey}
        ref={ref}
        url={linkDialogState.url}
        urlIsExternal={urlIsExternal}
        virtualElement={
          activeEditor?.getElementByKey(linkDialogState.linkNodeKey) ??
          virtualElement
        }
      />
      {/* playback link */}
      <Popper
        open={linkDialogState.type === 'preview' && isPlayback}
        anchorEl={virtualElement}
        autoFocus={true}
        placement={'bottom-start'}
      >
        <div
          style={{
            width: '120px',
            height: theRect.height,
          }}
          onMouseUp={onClickPlaybackLink}
        />
      </Popper>
    </>
  );
};

type LinkFields = Pick<EditLinkDialog, 'text' | 'url' | 'title'>;
const linkFields: {
  name: keyof LinkFields;
  label: string;
  placeholder: string;
}[] = [
  { name: 'text', label: 'Link text', placeholder: 'Optional' },
  { name: 'url', label: 'Address', placeholder: 'https://…' },
  { name: 'title', label: 'Tooltip text', placeholder: 'Optional' },
];

function LinkForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: EditLinkDialog;
  onSave: (value: LinkFields) => void;
  onCancel: () => void;
}) {
  const { control, handleSubmit } = useForm<LinkFields>({
    defaultValues: {
      text: initial.text,
      url: initial.url,
      title: initial.title,
    },
  });
  // A nested field must keep its selection while its link dialog has focus.
  const dialogProps = {
    open: true,
    onClose: onCancel,
    'data-editor-dialog': true,
  };
  return (
    <ModalDialog
      testId="edit-link"
      compact
      title={initial.linkNodeKey ? 'Edit link' : 'Insert link'}
      onDismiss={onCancel}
      buttons={[]}
      dialogProps={dialogProps}
    >
      <Stack
        component="form"
        onSubmit={handleSubmit(onSave)}
        sx={{ px: 'var(--rc-page-pad)', pb: 'var(--rc-page-pad)' }}
        spacing={2}
      >
        {linkFields.map(({ name, label, placeholder }) => (
          <Controller
            key={name}
            name={name}
            control={control}
            render={({ field }) => (
              <TextFieldMainUi
                id={`link-${name}`}
                stacked
                isClearable={false}
                isFullWidth
                required={name === 'url'}
                label={label}
                placeholder={placeholder}
                defaultValue={field.value}
                inputRef={field.ref}
                onBlur={field.onBlur}
                onChange={field.onChange}
              />
            )}
          />
        ))}

        <Stack direction="row" justifyContent="space-between">
          <ButtonModalCancelUi type="button" onClick={onCancel}>
            Cancel
          </ButtonModalCancelUi>
          <ButtonModalMainUi type="submit">Apply link</ButtonModalMainUi>
        </Stack>
      </Stack>
    </ModalDialog>
  );
}
