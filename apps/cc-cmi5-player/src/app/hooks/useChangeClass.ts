import { setModal } from '@rapid-cmi5/ui';
import { useDispatch, useSelector } from 'react-redux';
import { classChangeModalId } from '../components/CourseModals';
import { canChangeClassSel } from '../redux/auReducer';

/** The lesson can request a class or the learner can already have one. */
export function useChangeClass() {
  const dispatch = useDispatch();
  const canChange = useSelector(canChangeClassSel);
  if (!canChange) return undefined;
  return () =>
    dispatch(setModal({ type: classChangeModalId, id: '', name: '' }));
}
