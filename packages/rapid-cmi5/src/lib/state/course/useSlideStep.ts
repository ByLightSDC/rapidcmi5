import { useContext } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import {
  currentAu,
  currentBlock,
  navigateSlide,
  openSlidePath,
  setSlideCursor,
} from '../store/courseBuilderReducer';
import type { QuestionPlace } from '../dialogs/CourseBuilderTypes';
import type { RootState } from '../store/store';
import { RC5Context } from './RC5Context';
import { useCourseData } from './useCourseData';

export type SlideTarget = string | { filepath: string; cursor: QuestionPlace };

/**
 * Finds the slide of a file in the open course and gives the step that opens
 * it. There is none when the course has no such slide.
 */
export function useSlideStep() {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const openBlock = useSelector(currentBlock);
  const openLesson = useSelector(currentAu);
  const { saveSlide } = useContext(RC5Context);
  const { courseData, changeLesson } = useCourseData();

  return (target: SlideTarget) => {
    const filepath = typeof target === 'string' ? target : target.filepath;
    for (const [block, { aus }] of courseData.blocks.entries()) {
      for (const [lesson, { slides }] of aus.entries()) {
        const slide = slides.findIndex((item) => item.filepath === filepath);
        if (slide < 0) continue;
        return () => {
          if (block !== openBlock || lesson !== openLesson)
            changeLesson(block, lesson, slide);
          else if (saveSlide()) dispatch(navigateSlide(slide));
          else return;
          if (typeof target === 'string') return;
          if (openSlidePath(store.getState()) === filepath)
            dispatch(setSlideCursor(target.cursor));
        };
      }
    }
    return undefined;
  };
}
