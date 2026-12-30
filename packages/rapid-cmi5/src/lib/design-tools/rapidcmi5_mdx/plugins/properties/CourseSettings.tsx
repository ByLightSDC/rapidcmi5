import { useContext, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Divider, Stack, Typography } from '@mui/material';
import { Palette, Pencil } from 'lucide-react';
import { ToolbarButton } from '@rapid-cmi5/ui';
import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import { useHostOptions } from '../../../../app/HostOptionsContext';
import type { CoursePanel } from '../../../../app/hostOptions';
import { getStoredActivities } from '@rapid-cmi5/cmi5-build-common';
import { RC5Context } from '../../../../state/course/RC5Context';
import { useCourseData } from '../../../../state/course/useCourseData';
import {
  courseDataCache,
  currentAu,
  currentBlock,
  currentSlideNum,
  navigateSlide,
} from '../../../../state/store/courseBuilderReducer';
import { CourseRenamer } from '../../drawers/components/CourseRenamer';
import {
  DRAWER_TYPE,
  drawerMode$,
  stylesShowSeq$,
} from '../../toolbar/components/drawers';

/** The editor owns the controls and the host provides a place for them. */
export function CourseSettings() {
  const register = useHostOptions().settings?.registerCoursePanel;
  const [panel, show] = useState<CoursePanel | null>(null);
  useLayoutEffect(() => register?.(show), [register]);
  return panel
    ? createPortal(<CurrentCourse {...panel} />, panel.target)
    : null;
}

function CurrentCourse({ section, close, pending, edit }: CoursePanel) {
  const enterEditor =
    edit ??
    ((action: () => void) => {
      close();
      action();
    });
  const course = useSelector(courseDataCache);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const sequence = useCellValue(stylesShowSeq$);
  const show = usePublisher(stylesShowSeq$);
  const drawer = usePublisher(drawerMode$);
  if (!course?.courseTitle)
    return <Typography>Open a course to change its settings.</Typography>;
  return (
    <Stack spacing={2}>
      <Typography variant="subtitle1">{course.courseTitle}</Typography>
      {section === 'course-details' && (
        <>
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
            {course.courseId}
          </Typography>
          <div>
            <ToolbarButton
              Icon={Pencil}
              label="Rename course"
              variant="outlined"
              disabled={pending}
              onClick={(event) => setAnchor(event.currentTarget)}
            />
          </div>
          {anchor && (
            <CourseRenamer anchor={anchor} onClose={() => setAnchor(null)} />
          )}
        </>
      )}
      {section === 'player-appearance' && (
        <div>
          <ToolbarButton
            Icon={Palette}
            label="Course Appearance"
            variant="outlined"
            disabled={pending}
            onClick={() =>
              enterEditor(() => {
                drawer(DRAWER_TYPE.STYLES);
                show(sequence + 1);
              })
            }
          />
        </div>
      )}
      {section === 'lab-connections' && (
        <CourseLabs edit={enterEditor} pending={pending} />
      )}
      {pending && (
        <Typography variant="body2">
          Apply or cancel your device settings before editing the course.
        </Typography>
      )}
    </Stack>
  );
}

function labNames(markdown?: string) {
  if (!markdown || !/:::(?:scenario|consoles)/.test(markdown)) return [];
  try {
    return getStoredActivities(markdown).flatMap(({ name, data }) => {
      if (name !== 'scenario' && name !== 'consoles') return [];
      if (
        data &&
        typeof data === 'object' &&
        'name' in data &&
        typeof data.name === 'string' &&
        data.name.trim()
      )
        return [data.name];
      return [name === 'scenario' ? 'Individual or class lab' : 'Team lab'];
    });
  } catch {
    return ['Could not read the lab on this slide.'];
  }
}

function CourseLabs({
  edit,
  pending,
}: Required<Pick<CoursePanel, 'edit' | 'pending'>>) {
  const course = useSelector(courseDataCache);
  const block = useSelector(currentBlock);
  const lesson = useSelector(currentAu);
  const slide = useSelector(currentSlideNum);
  const { getMarkdownData, saveSlide } = useContext(RC5Context);
  const { changeLesson } = useCourseData();
  const dispatch = useDispatch();
  const current = getMarkdownData();
  const labs = course?.blocks.flatMap(({ aus }, b) =>
    aus.flatMap(({ auName, slides }, l) =>
      slides.flatMap(({ slideTitle, content }, s) => {
        const same = b === block && l === lesson;
        const names = labNames(
          same && slide === s ? (current ?? content) : content,
        );
        return names.map((name, index) => (
          <Stack key={`${b}/${l}/${s}/${index}`} spacing={1}>
            <Divider />
            <Typography variant="subtitle2">
              {auName} · {slideTitle}
            </Typography>
            <Typography variant="body2">{name}</Typography>
            <div>
              <ToolbarButton
                label="Edit on slide"
                Icon={Pencil}
                disabled={pending}
                onClick={() =>
                  edit(() => {
                    if (!same) changeLesson(b, l, s);
                    else if (saveSlide()) dispatch(navigateSlide(s));
                  })
                }
              />
            </div>
          </Stack>
        ));
      }),
    ),
  );
  return labs?.length ? (
    labs
  ) : (
    <Typography variant="body2">No lab blocks in this course.</Typography>
  );
}
