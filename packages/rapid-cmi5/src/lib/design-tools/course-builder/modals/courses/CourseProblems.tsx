import { useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Link,
  Stack,
  Typography,
} from '@mui/material';
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
} from 'lucide-react';
import {
  type CourseData,
  UnreadSlideError,
} from '@rapid-cmi5/cmi5-build-common';
import { controlSizes, debugLogError, dialogLayout } from '@rapid-cmi5/ui';
import {
  type CourseProblem,
  inspectCourse,
} from '../../../../features/courseProblems/courseProblems';
import type { SlideTarget } from '../../../../state/course/useSlideStep';
import { GitContext } from '../../../../state/session/GitContext';

type Checks = Awaited<ReturnType<typeof inspectCourse>>;

/** Read the saved course once per dialog. Export can proceed while checks are running. */
export function useCourseChecks() {
  const { readSavedCourse, measurePackage } = useContext(GitContext);
  const read = useRef(readSavedCourse);
  const measure = useRef(measurePackage);
  const [course, setCourse] = useState<CourseData>();
  const [checks, setChecks] = useState<Checks>();
  const [bytes, setBytes] = useState<number>();
  const [failed, setFailed] = useState<string[]>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const missing: string[] = [];
    async function check() {
      const saved = await read.current((message) => missing.push(message));
      if (signal.aborted) return;
      if (!saved) {
        setFailed(missing);
        return;
      }
      setCourse(saved.courseData);
      const result = await inspectCourse(saved.courseData, signal, missing);
      if (signal.aborted) return;
      setChecks(result);
      // The export works without the size, so a failure only leaves it out.
      const size = await measure.current(saved).catch(debugLogError);
      if (!signal.aborted && size) setBytes(size);
    }
    check().catch((error) => {
      if (signal.aborted) return;
      if (error instanceof UnreadSlideError) missing.push(error.message);
      setFailed(missing);
      debugLogError(error);
    });
    return () => controller.abort();
  }, []);
  return { course, checks, failed, bytes };
}

/** Gives the step that shows a slide, or nothing if it cannot be opened. */
export type SlideStep = (target: SlideTarget) => (() => void) | undefined;

/** The text of an alert scrolls, which would cut the ring around a link. */
const wholeFocusRing = { '& .MuiAlert-message': { overflow: 'visible' } };

/** Names where a problem is, with a link if the slide is in the open course. */
function Problem({
  problem: { lesson, slide, part, message, cursor },
  slideStep,
}: {
  problem: CourseProblem;
  slideStep: SlideStep;
}) {
  if (lesson === undefined) return <div>{message}</div>;
  const place = [
    `Lesson "${lesson}"`,
    ...(slide ? [`slide "${slide.title}"`] : []),
    ...(part ? [part] : []),
  ].join(', ');
  const filepath = slide?.filepath;
  const open = filepath
    ? slideStep(cursor ? { filepath, cursor } : filepath)
    : undefined;
  return (
    <Box sx={{ overflowWrap: 'anywhere' }}>
      {open ? (
        <Link
          component="button"
          type="button"
          variant="inherit"
          onClick={open}
          sx={{ textAlign: 'start', verticalAlign: 'baseline' }}
        >
          {place}:
        </Link>
      ) : (
        `${place}:`
      )}{' '}
      {message}
    </Box>
  );
}

export function CourseProblems({
  checks,
  failed,
  slideStep,
}: {
  checks: Checks;
  failed?: string[];
  slideStep: SlideStep;
}) {
  const [open, setOpen] = useState(false);
  if (!checks && !failed?.length)
    return (
      <Typography role="status" variant="body2">
        {failed ? 'Course checks unavailable.' : 'Checking course…'}
      </Typography>
    );
  const problems =
    checks?.problems ?? failed?.map((message) => ({ message })) ?? [];
  const pictures = checks?.pictures ?? [];
  const hints = pictures.length;
  const count = problems.length;
  const Icon = count ? CircleAlert : CircleCheck;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <Stack spacing={1}>
      <Button
        fullWidth
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        sx={{
          ...dialogLayout.exportRow,
          ...dialogLayout.exportChecks,
          ...(count ? dialogLayout.review : dialogLayout.passed),
        }}
        startIcon={<Icon size={controlSizes.smallIcon} />}
        endIcon={<Arrow size={controlSizes.smallIcon} />}
      >
        {count
          ? `${count} course ${count === 1 ? 'problem' : 'problems'}`
          : 'All course checks passed'}
        {hints > 0 && ` · ${hints} ${hints === 1 ? 'hint' : 'hints'}`}
        <Typography component="span" sx={dialogLayout.exportCheckAction}>
          {open ? 'Hide checks' : 'View checks'}
        </Typography>
      </Button>
      {open &&
        (count ? (
          <Alert severity="warning" sx={wholeFocusRing}>
            <AlertTitle>Check these before you export</AlertTitle>
            {problems.map((problem, index) => (
              <Problem key={index} problem={problem} slideStep={slideStep} />
            ))}
            <div>
              {failed
                ? 'Course checks could not finish.'
                : 'You can still download the package.'}
            </div>
          </Alert>
        ) : (
          <Typography variant="body2" sx={{ p: 1 }}>
            No problems found with quiz or CTF answers, lab settings or lesson
            completion rules.
          </Typography>
        ))}
      {open && hints > 0 && (
        <Alert severity="info" sx={wholeFocusRing}>
          <AlertTitle>Pictures without alt text</AlertTitle>
          {pictures.map((problem, index) => (
            <Problem key={index} problem={problem} slideStep={slideStep} />
          ))}
          <div>
            Learners who cannot see a picture hear its alt text. Leave it empty
            only for decoration.
          </div>
        </Alert>
      )}
    </Stack>
  );
}
