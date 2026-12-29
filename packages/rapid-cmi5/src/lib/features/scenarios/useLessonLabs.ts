import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useSelector } from 'react-redux';
import { markdown$ } from '@mdxeditor/editor';
import { useRealm } from '@mdxeditor/gurx';
import {
  courseDataCache,
  currentAu,
  currentBlock,
  currentSlideNum,
} from '../../state/store/courseBuilderReducer';
import { addLabs, countLabs, LabCount } from './labProblems';

/**
 * Counts the labs of the open lesson. The open slide counts as it is in the
 * editor now, also before it is saved.
 */
export function useLessonLabs(): LabCount {
  const realm = useRealm();
  const { blocks } = useSelector(courseDataCache);
  const block = useSelector(currentBlock);
  const au = useSelector(currentAu);
  const slides = blocks[block]?.aus[au]?.slides;
  const openSlide = useSelector(currentSlideNum);

  const subscribe = useCallback(
    (onChange: () => void) => realm.sub(markdown$, onChange),
    [realm],
  );
  // A text as the snapshot renders again only when a count changes.
  const readOpenSlide = useMemo(() => {
    let text: string | undefined;
    let snapshot = '';
    return () => {
      const current = realm.getValue(markdown$);
      if (current !== text) {
        text = current;
        const { individual, team } = countLabs(current);
        snapshot = `${individual},${team}`;
      }
      return snapshot;
    };
  }, [realm]);
  const shown = useSyncExternalStore(subscribe, readOpenSlide);

  const others = useMemo(
    () =>
      addLabs(
        (slides ?? [])
          .filter((_slide, index) => index !== openSlide)
          .map(({ content }) => countLabs(content)),
      ),
    [slides, openSlide],
  );
  return useMemo(() => {
    const [individual, team] = shown.split(',').map(Number);
    return addLabs([others, { individual, team }]);
  }, [others, shown]);
}
