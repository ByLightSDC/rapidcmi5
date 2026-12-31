import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { useTheme } from '@mui/material';
import {
  type CourseAU,
  type CourseAUProgress,
  type Rc5Theme,
  hasSlideActivities,
} from '@rapid-cmi5/cmi5-build-common';
import { setDividerColor, setIconColor } from '../../../redux/commonAppReducer';
import { productTokens, surfaceMode } from '../../../styles/theme';
import CourseLogo from './Menu/CourseLogo';
import {
  ReadingSettings,
  type useReadingSettings,
} from './Menu/ReadingSettings';
import PlayerFrame, { type PlayerFrameProps } from './frame/PlayerFrame';
import type { SlideEntry } from './frame/ContentsList';

/** The slides for the list. A slide that was failed stays marked as failed. */
export function lessonEntries(
  slides: CourseAU['slides'],
  unit?: CourseAUProgress | null,
): SlideEntry[] {
  return (slides ?? []).map(({ slideTitle }, index) => {
    const guid = unit?.courseStructure.slides[index]?.slideGuid;
    const status = guid ? unit?.progress?.slideStatus?.[guid] : undefined;
    const result = (): SlideEntry['result'] => {
      if (status?.failed) return 'failed';
      if (status?.passed) return 'passed';
      if (status?.completed) return 'completed';
      if (status?.viewed) return 'viewed';
      return undefined;
    };
    return {
      title: slideTitle,
      result: result(),
      activityRequired: Boolean(
        unit?.slideActivitiesMeta && guid && hasSlideActivities(unit, guid),
      ),
    };
  });
}

type FrameProps = Pick<
  PlayerFrameProps,
  | 'children'
  | 'courseTitle'
  | 'activeIndex'
  | 'slides'
  | 'canNavigate'
  | 'progress'
  | 'onSelect'
  | 'infoTools'
  | 'saveStatus'
  | 'visitNotice'
  | 'contentRef'
  | 'dock'
  | 'showExit'
> & {
  lesson: CourseAU;
  rc5Theme?: Rc5Theme;
  logoPath?: string;
  reading: ReturnType<typeof useReadingSettings>;
};
export function LessonFrame({
  lesson,
  rc5Theme,
  logoPath,
  reading,
  courseTitle,
  ...props
}: FrameProps) {
  const currentTheme = useTheme();
  const dispatch = useDispatch();
  useEffect(() => {
    dispatch(setIconColor(currentTheme.button.iconColor));
    dispatch(
      setDividerColor(
        currentTheme.input.outlineColor || currentTheme.palette.divider,
      ),
    );
  }, [currentTheme, dispatch]);
  const overrides:
    | {
        palette?: { background?: { default?: string; paper?: string } };
        button?: { iconColor?: string };
      }
    | undefined = rc5Theme?.[currentTheme.palette.mode];
  const background = overrides?.palette?.background;
  const bar = background?.default ?? currentTheme.palette.background.paper;
  const barColours = {
    background: bar,
    icon:
      overrides?.button?.iconColor ??
      (background?.default || background?.paper
        ? productTokens.surface[surfaceMode(bar, currentTheme.palette.mode)]
            .wordmark
        : undefined),
  };

  return (
    <PlayerFrame
      {...props}
      barColours={barColours}
      logo={<CourseLogo path={logoPath} bar={barColours.background} />}
      courseTitle={courseTitle || lesson?.title}
      lessonTitle={lesson?.auName || 'In this lesson'}
      textSize={reading.preference.size}
      readingTools={<ReadingSettings {...reading} />}
    />
  );
}
