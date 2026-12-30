import { useContext, useEffect, useRef, useState } from 'react';
import { Alert, AlertTitle, Box, Button, Typography } from '@mui/material';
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
import { inspectCourse } from '../../../../features/courseProblems/courseProblems';
import { GitContext } from '../../../../state/session/GitContext';

type Checks = Awaited<ReturnType<typeof inspectCourse>>;

/** Read the saved course once per dialog. Export can proceed while checks are running. */
export function useCourseChecks() {
  const { readSavedCourse } = useContext(GitContext);
  const read = useRef(readSavedCourse);
  const [course, setCourse] = useState<CourseData>();
  const [checks, setChecks] = useState<Checks>();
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
      setCourse(saved);
      const result = await inspectCourse(saved, signal, missing);
      if (!signal.aborted) setChecks(result);
    }
    check().catch((error) => {
      if (signal.aborted) return;
      if (error instanceof UnreadSlideError) missing.push(error.message);
      setFailed(missing);
      debugLogError(error);
    });
    return () => controller.abort();
  }, []);
  return { course, checks, failed };
}

export function CourseProblems({
  checks,
  failed,
}: {
  checks: Checks;
  failed?: string[];
}) {
  const [open, setOpen] = useState(false);
  if (!checks && !failed?.length)
    return (
      <Typography role="status" variant="body2">
        {failed ? 'Course checks unavailable.' : 'Checking course…'}
      </Typography>
    );
  const problems = checks?.problems ?? failed ?? [];
  const count = problems.length;
  const Icon = count ? CircleAlert : CircleCheck;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <Box>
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
        <Typography component="span" sx={dialogLayout.exportCheckAction}>
          {open ? 'Hide checks' : 'View checks'}
        </Typography>
      </Button>
      {open &&
        (count ? (
          <Alert severity="warning">
            <AlertTitle>Check these before you export</AlertTitle>
            {problems.map((problem, index) => (
              <div key={index}>{problem}</div>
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
    </Box>
  );
}
