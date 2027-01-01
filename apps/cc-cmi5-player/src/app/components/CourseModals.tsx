import type { InitScenarioResponse } from '../types/SlideState';
import { httpStatus } from '../utils/httpStatus';
import { useDispatch, useSelector } from 'react-redux';

/* Constants */
import { useEffect } from 'react';
import { getScenarioDirectives } from '@rapid-cmi5/cmi5-build-common';
import { readStoredClassId, storeClassId } from '../session/classRegistration';
import {
  auJsonSel,
  setClassId,
  setIsSessionInitialized,
} from '../redux/auReducer';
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

  const lesson = useSelector(auJsonSel);
  const handleCancel = () => {
    dispatch(setModal({ type: '', id: null, name: null }));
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
      dispatch(setClassId(previousClassId));
    }
  }, [dispatch, previousClassId]);

  const StyledForm = theForm;
  const isClassForm =
    modalObj.type === classPromptModalId ||
    modalObj.type === classChangeModalId;
  if (!isClassForm) return null;
  let classId = previousClassId || lesson.defaultClassId;
  if (!classId) {
    for (const slide of lesson.slides) {
      if (typeof slide.content !== 'string') continue;
      const lab = getScenarioDirectives(slide.content)[0];
      if (lab) {
        classId = lab.defaultClassId;
        break;
      }
    }
  }
  return (
    <ModalDialog
      title="Enter Class"
      onEscape={handleCancel}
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
            classId: classId ?? '',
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
