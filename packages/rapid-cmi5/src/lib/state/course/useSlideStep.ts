import { useContext } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  currentAu,
  currentBlock,
  navigateSlide,
} from '../store/courseBuilderReducer';
import { RC5Context } from './RC5Context';
import { useCourseData } from './useCourseData';

/**
 * Finds the slide of a file in the open course and gives the step that opens
 * it. There is none when the course has no such slide.
 */
export function useSlideStep() {
  const dispatch = useDispatch();
  const openBlock = useSelector(currentBlock);
  const openLesson = useSelector(currentAu);
  const { saveSlide } = useContext(RC5Context);
  const { courseData, changeLesson } = useCourseData();

  return (filepath: string) => {
    for (const [block, { aus }] of courseData.blocks.entries()) {
      for (const [lesson, { slides }] of aus.entries()) {
        const slide = slides.findIndex((item) => item.filepath === filepath);
        if (slide < 0) continue;
        return () => {
          if (block !== openBlock || lesson !== openLesson)
            changeLesson(block, lesson, slide);
          else if (saveSlide()) dispatch(navigateSlide(slide));
        };
      }
    }
    return undefined;
  };
}
