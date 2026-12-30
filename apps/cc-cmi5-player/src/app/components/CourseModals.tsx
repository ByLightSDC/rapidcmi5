import type { InitScenarioResponse } from '../types/SlideState';
import { httpStatus } from '../utils/httpStatus';
import { useDispatch, useSelector } from 'react-redux';

/* Constants */
import { useEffect, useState } from 'react';
import { readStoredClassId, storeClassId } from '../session/classRegistration';
import { setClassId, setIsSessionInitialized } from '../redux/auReducer';
import theForm from './ClassPromptForm';
import { defaultClassEntryData } from '../session/constants';
import { sendClassEventVerb } from '../utils/LmsStatementManager';
import { debugLogError } from '../debug';
import {
  modal,
  setModal,
  ModalDialog,
  FormControlUIProvider,
  FormCrudType,
} from '@rapid-cmi5/ui';

export const classPromptModalId = 'prompt-class-id';
export const classChangeModalId = 'change-class-id';
export const classPromptWarningModalId = 'prompt-class-warning';

/**
 * Modals used by Course
 * @param {tSelectionModalProps} props
 * @returns
 */
export default function CourseModals({
  onClassScenarios,
}: {
  onClassScenarios: (
    data: Partial<InitScenarioResponse>,
    classId: string,
  ) => void;
}) {
  const modalObj = useSelector(modal);
  const dispatch = useDispatch();

  const previousClassId = readStoredClassId();

  const [localClassId, setLocalClassId] = useState(previousClassId);

  const handleCancel = () => {
    if (modalObj.type === classChangeModalId) {
      dispatch(
        setModal({
          type: '',
          id: null,
          name: null,
        }),
      );
      return;
    }

    dispatch(
      setModal({
        type: classPromptWarningModalId,
        id: null,
        name: null,
        meta: {
          title: 'Class Required',
          message: 'Enter a class ID and select Save.',
        },
      }),
    );
  };

  // re open prompt
  const handleCloseWarning = () => {
    dispatch(setModal({ type: classPromptModalId, id: '', name: '' }));
  };

  const handleSubmitResponse = async (
    isSuccess: boolean,
    data: Partial<InitScenarioResponse> | null,
    message: string,
    payload?: { classId: string },
  ) => {
    if (isSuccess) {
      const assignedClassId =
        (typeof data?.classId === 'string' && data.classId) ||
        payload?.classId ||
        '';
      onClassScenarios(data ?? {}, assignedClassId);

      storeClassId(assignedClassId);
      dispatch(setClassId(assignedClassId));
      dispatch(setModal({ type: '', id: null, name: null }));
      dispatch(setIsSessionInitialized(true));
      try {
        await sendClassEventVerb(assignedClassId);
      } catch (error) {
        debugLogError('Error sending classEvent verb to LRS', {
          status: httpStatus(error),
        });
      }
    }
  };

  useEffect(() => {
    if (previousClassId !== null) {
      setLocalClassId(previousClassId);
      dispatch(setClassId(previousClassId));
    }
  }, [dispatch, previousClassId]);

  useEffect(() => {
    //console.log('inject localClassId', localClassId);
  }, [localClassId]);

  const StyledForm = theForm;

  const isClassForm =
    modalObj.type === classPromptModalId ||
    modalObj.type === classChangeModalId;
  // Cancel aborts the form's requests. Returning from the warning needs a fresh form.
  if (modalObj.type === classPromptWarningModalId) {
    return (
      <ModalDialog
        key={classPromptWarningModalId}
        testId={classPromptWarningModalId}
        buttons={['Ok']}
        onEscape={handleCloseWarning}
        dialogProps={{ open: true }}
        message={modalObj.meta?.message || ''}
        title={modalObj.meta?.title || 'Warning'}
        handleAction={handleCloseWarning}
      />
    );
  }
  if (!isClassForm) return null;
  return (
    <ModalDialog
      title="Enter Class"
      inset
      compact
      buttons={[]}
      dialogProps={{ open: true }}
    >
      <FormControlUIProvider>
        <StyledForm
          crudType={FormCrudType.create}
          defaultCache={{
            ...defaultClassEntryData,
            classId: localClassId,
          }}
          isModal={true}
          uuid={undefined}
          onCancel={handleCancel}
          onClose={handleCancel}
          onResponse={handleSubmitResponse}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}
