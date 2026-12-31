import { useDispatch, useSelector } from 'react-redux';
import {
  currentAu,
  currentBlock,
  currentSlideNum,
  navigateSlide,
} from '../../../state/store/courseBuilderReducer';
import { RC5Context } from '../../../state/course/RC5Context';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import { useAddSlide } from '../../../state/course/useAddSlide';
import { useContext } from 'react';
import { GitContext } from '../../../state/session/GitContext';

import { controlSizes, ToolButton, ToolbarButton } from '@rapid-cmi5/ui';
import { ChevronLeft, ChevronRight, FilePlus2, Trash2 } from 'lucide-react';
import { Stack } from '@mui/material';

export function SlideNavigation() {
  const dispatch = useDispatch();
  const index = useSelector(currentSlideNum);
  const { lessonSlides, saveSlide } = useContext(RC5Context);
  const count = lessonSlides.length;
  const go = (to: number) => {
    if (saveSlide()) dispatch(navigateSlide(to));
  };

  return (
    <Stack
      component="nav"
      aria-label={`Slide ${index + 1} of ${count}`}
      direction="row"
      flexWrap="wrap"
      justifyContent="space-between"
      sx={{
        width: 'var(--rc-reading-width, 100%)',
        mx: 'auto',
        mt: 2.25,
        pt: 3,
        borderTop: 1,
        borderColor: 'var(--rc-seam)',
        '& .MuiButton-root.Mui-disabled': {
          color: 'var(--rc-text)',
          opacity: controlSizes.disabledOpacity,
        },
        '& .MuiButton-outlined:not(.Mui-disabled)': {
          borderColor: 'var(--rc-field-border)',
        },
        gap: 1,
      }}
    >
      <ToolbarButton
        Icon={ChevronLeft}
        label="Previous Slide"
        disabled={index <= 0}
        onClick={() => go(index - 1)}
      >
        Previous slide
      </ToolbarButton>
      <ToolbarButton
        Icon={ChevronRight}
        iconEnd
        variant="outlined"
        label="Next Slide"
        disabled={index >= count - 1}
        onClick={() => go(index + 1)}
      >
        Next slide
      </ToolbarButton>
    </Stack>
  );
}

export const SlideMenu = () => {
  const currentSlideIndex = useSelector(currentSlideNum);
  const currentBlockIndex = useSelector(currentBlock);
  const currentAuIndex = useSelector(currentAu);

  const { currentRepo } = useContext(GitContext);
  const { promptDeleteSlide } = useRC5Prompts();
  const { saveSlide, lessonSlides } = useContext(RC5Context);
  const addSlide = useAddSlide();

  const onAddSlide = async () => {
    if (!currentRepo) return;
    if (!saveSlide()) return;
    const insertionPoint = currentSlideIndex + 1;

    await addSlide({
      blockIndex: currentBlockIndex,
      auIndex: currentAuIndex,
      insertionPoint,
    });
  };

  return (
    <>
      <ToolButton
        Icon={FilePlus2}
        label="Add Slide"
        disabled={lessonSlides.length < 1}
        onClick={onAddSlide}
      />
      <ToolButton
        Icon={Trash2}
        label="Delete Slide"
        disabled={lessonSlides.length <= 1}
        onClick={() => promptDeleteSlide(currentAuIndex, currentSlideIndex)}
      />
    </>
  );
};
