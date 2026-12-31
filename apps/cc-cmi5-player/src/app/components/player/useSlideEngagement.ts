import { useCallback, type RefObject } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { ReaderSession } from '@rapid-cmi5/ui';
import { useReadingProgress } from '@rapid-cmi5/ui/reader';
import { auJsonSel } from '../../redux/auReducer';
import { store } from '../../redux/store';
import { recordSlideEngagement } from '../../utils/AuUtils';
import { logger } from '../../debug';

export function useRecordEngagement() {
  const lesson = useSelector(auJsonSel);
  const dispatch = useDispatch();
  return useCallback<ReaderSession['engage']>(
    (index, eventType) => {
      logger.debug('Slide engagement met', { slide: index, eventType }, 'lms');
      recordSlideEngagement(index, eventType, lesson, dispatch, store.getState);
    },
    [dispatch, lesson],
  );
}

export function useSlideEngagement(
  activeTab: number,
  slideData: unknown,
  sentinelRef: RefObject<HTMLElement>,
) {
  const lesson = useSelector(auJsonSel);
  const engage = useRecordEngagement();
  useReadingProgress(activeTab, slideData, sentinelRef, lesson, engage);
}
