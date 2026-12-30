import { useContext, useMemo, useState } from 'react';
import {
  Box,
  Checkbox,
  FormControlLabel,
  Stack,
  Typography,
} from '@mui/material';
import { Folder, ListFilter } from 'lucide-react';
import { controlSizes, ToolButton } from '@rapid-cmi5/ui';
import DirectoryTree from '../../course-builder/GitViewer/Components/SelectedRepo/DirectoryTree';
import { GitContext } from '../../../state/session/GitContext';
import { filterTreePath } from '../../course-builder/GitViewer/Components/SelectedRepo/treeHelpers';
import { useSelector } from 'react-redux';
import { openSlide } from '../../../state/store/courseBuilderReducer';
import { dirname } from 'path-browserify';

export const FileDrawer = () => {
  const { currentCourse, currentRepo, directoryTree } = useContext(GitContext);
  const slide = useSelector(openSlide);
  const [courseOnly, setCourseOnly] = useState(false);
  const [lessonOnly, setLessonOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const course = currentCourse?.basePath;
  const lesson = slide?.filepath ? dirname(slide.filepath) : undefined;
  const filter =
    courseOnly && course ? (lessonOnly && lesson ? lesson : course) : undefined;
  const visible = useMemo(
    () => (filter ? filterTreePath(filter, directoryTree) : directoryTree),
    [filter, directoryTree],
  );
  return (
    <Stack
      data-testid="file-drawer"
      gap={1}
      sx={{ height: '100%', minHeight: 0, px: 1.5, pb: 2 }}
    >
      <Stack direction="row" alignItems="center" gap={1}>
        <Folder size={controlSizes.smallIcon} />
        <Typography
          variant="subtitle2"
          component="span"
          noWrap
          title={currentRepo ?? undefined}
          sx={{ flex: 1 }}
        >
          {currentRepo}
        </Typography>
        <ToolButton
          label={showFilters ? 'Hide Filters' : 'Show Filters'}
          Icon={ListFilter}
          aria-expanded={showFilters}
          pressed={showFilters}
          badge={filter ? (lessonOnly && lesson ? 2 : 1) : undefined}
          onClick={() => setShowFilters(!showFilters)}
        />
      </Stack>
      {showFilters && (
        <Stack>
          <FormControlLabel
            label="Show Files of This Course Only"
            control={
              <Checkbox
                data-testid="show-course-files-only"
                disabled={!course}
                checked={!!course && courseOnly}
                onChange={(_, checked) => {
                  setCourseOnly(checked);
                  if (!checked) setLessonOnly(false);
                }}
              />
            }
          />
          {courseOnly && (
            <FormControlLabel
              label="Show Lesson Files Only"
              control={
                <Checkbox
                  data-testid="show-lesson-files-only"
                  disabled={!lesson}
                  checked={!!lesson && lessonOnly}
                  onChange={(_, checked) => setLessonOnly(checked)}
                />
              }
            />
          )}
        </Stack>
      )}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {currentRepo && (
          <DirectoryTree
            key={filter ?? currentRepo}
            currentRepo={currentRepo}
            directoryTree={visible}
            initialFolder={lesson ?? course}
          />
        )}
      </Box>
      <Typography variant="body2" color="text.secondary">
        Open a file to view it. Drop media into a folder to add it to the
        project.
      </Typography>
    </Stack>
  );
};
