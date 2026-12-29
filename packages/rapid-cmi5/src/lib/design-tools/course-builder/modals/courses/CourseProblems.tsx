import { useContext, useEffect, useRef, useState } from 'react';
import { Alert, AlertTitle } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { debugLogError } from '@rapid-cmi5/ui';
import { findCourseProblems } from '../../../../features/courseProblems/courseProblems';
import { GitContext } from '../../../../state/session/GitContext';

const MAX_LISTED_PROBLEMS = 5;

/**
 * Lists what the author should check before the export. The form stays usable
 * while the course is read, and shows nothing when it cannot be read, because
 * the export itself reports that.
 */
export function CourseProblems() {
  const { readSavedCourse } = useContext(GitContext);
  // The course is read once for each time that the dialog opens.
  const read = useRef(readSavedCourse);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const listProblems = async () => {
      const course = await read.current();
      if (!course || signal.aborted) return;
      const found = await findCourseProblems(course, signal);
      if (!signal.aborted) setProblems(found);
    };
    listProblems().catch((error) => debugLogError(error));
    return () => controller.abort();
  }, []);

  if (problems.length === 0) return null;
  const others = problems.length - MAX_LISTED_PROBLEMS;
  return (
    <Grid size={12}>
      <Alert severity="warning">
        <AlertTitle>Check these before you export</AlertTitle>
        {problems.slice(0, MAX_LISTED_PROBLEMS).map((problem, index) => (
          <div key={index}>{problem}</div>
        ))}
        {others > 0 && <div>and {others} more</div>}
        <div>You can still download the package.</div>
      </Alert>
    </Grid>
  );
}
