import { useDispatch, useSelector } from 'react-redux';
import { LessonResultDialog } from '@rapid-cmi5/ui/reader';

import { auJsonSel } from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';

export default function UnitResultDialog() {
  const auJson = useSelector(auJsonSel);
  const dispatch = useDispatch();
  return (
    <LessonResultDialog
      // The synthetic exit slide always sits one past the last real slide.
      onExit={() => dispatch(setActiveTab(auJson?.slides?.length ?? 0))}
    />
  );
}
