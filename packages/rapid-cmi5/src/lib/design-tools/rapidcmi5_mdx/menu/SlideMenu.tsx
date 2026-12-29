import { Stack, Typography, useTheme } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import NoteAddIcon from '@mui/icons-material/NoteAdd';

import { useDispatch, useSelector } from 'react-redux';
import {
  currentAu,
  currentBlock,
  currentSlideNum,
  navigateSlide,
} from '../../../state/store/courseBuilderReducer';
import { RC5Context } from '../../../state/course/RC5Context';
import { useAddSlide } from '../../../state/course/useAddSlide';
import { useContext } from 'react';
import { GitContext } from '../../../state/session/GitContext';

/**
 * Icons
 */

import { MUIButtonWithTooltip } from '../toolbar/components/MUIButtonWithTooltip';

/**
 * Menu to deal with adding slides, navigating slides, deleting slide
 * @param param0
 * @returns
 */
export const SlideMenu = () => {
  const dispatch = useDispatch();
  const currentSlideIndex = useSelector(currentSlideNum);
  const currentBlockIndex = useSelector(currentBlock);
  const currentAuIndex = useSelector(currentAu);

  const { currentRepo } = useContext(GitContext);
  const { deleteSlide, saveSlide, lessonSlides } = useContext(RC5Context);
  const addSlide = useAddSlide();

  const onAddSlide = async () => {
    if (!currentRepo) return;
    if (!saveSlide()) return;
    // Insert at the next value
    const insertionPoint = currentSlideIndex + 1;
    // Go from index value to actual slide numbering starting at 1
    const slideTitle = `Slide ${insertionPoint + 1}`;

    await addSlide({
      blockIndex: currentBlockIndex,
      auIndex: currentAuIndex,
      slideTitle,
      insertionPoint,
    });
  };

  const onDeleteSlide = (slideIndex?: number) => {
    deleteSlide(currentAuIndex, slideIndex ?? currentSlideIndex);
  };

  /**
   * setCurrentSlideIndex
   */
  const onNextSlide = () => {
    if (!saveSlide()) return;
    dispatch(navigateSlide(currentSlideIndex + 1));
  };

  /**
   * setCurrentSlideIndex
   * @param slideNum
   */
  const onPrevSlide = () => {
    if (!saveSlide()) return;
    dispatch(navigateSlide(currentSlideIndex - 1));
  };

  const theme = useTheme();
  const { palette } = theme;
  return (
    <Stack
      direction="row"
      sx={{
        width: '100%',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <Stack
        direction="row"
        sx={{
          backgroundColor: 'transparent',

          borderRadius: '6px',
          justifyContent: 'center',
          alignItems: 'center',
          padding: 0.2,
          paddingLeft: 1,
          paddingRight: 1,
        }}
      >
        <MUIButtonWithTooltip
          disabled={lessonSlides.length <= 1}
          sx={{ color: 'secondary' }}
          title="Delete Slide"
          aria-label="delete-slide"
          onClick={() => {
            onDeleteSlide();
          }}
        >
          <DeleteForeverIcon
            color="inherit"
            style={{
              fill:
                lessonSlides.length <= 1
                  ? theme.palette.action.disabled
                  : theme.palette.primary.main,
            }}
          />
        </MUIButtonWithTooltip>
        <MUIButtonWithTooltip
          disabled={currentSlideIndex <= 0}
          sx={{ color: 'primary' }}
          title="Previous Slide"
          aria-label="prev-slide"
          onClick={onPrevSlide}
        >
          <ArrowBackIcon
            color="inherit"
            style={{
              fill:
                currentSlideIndex <= 0
                  ? theme.palette.action.disabled
                  : theme.palette.primary.main,
            }}
          />
        </MUIButtonWithTooltip>
        <Typography
          sx={{
            height: '20px',
            color: palette.text.secondary,
          }}
        >
          {`${currentSlideIndex + 1} / ${lessonSlides.length}`}
        </Typography>
        <MUIButtonWithTooltip
          disabled={currentSlideIndex >= lessonSlides.length - 1}
          sx={{ color: 'primary' }}
          title="Next Slide"
          aria-label="next-slide"
          onClick={onNextSlide}
        >
          <ArrowForwardIcon
            color="inherit"
            style={{
              fill:
                currentSlideIndex >= lessonSlides.length - 1
                  ? theme.palette.action.disabled
                  : theme.palette.primary.main,
            }}
          />
        </MUIButtonWithTooltip>
        <MUIButtonWithTooltip
          data-testid="add-markdown-slide-button"
          disabled={lessonSlides.length < 1}
          sx={{ color: 'secondary' }}
          title="Add Slide"
          aria-label="add-markdown-slide"
          onClick={() => onAddSlide()}
        >
          <NoteAddIcon
            color="inherit"
            style={{
              fill:
                lessonSlides.length < 1
                  ? theme.palette.action.disabled
                  : theme.palette.primary.main,
            }}
          />
        </MUIButtonWithTooltip>
      </Stack>
    </Stack>
  );
};
