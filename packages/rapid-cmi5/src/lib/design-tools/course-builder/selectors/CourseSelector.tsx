import { useId, useState } from 'react';
import Tooltip from '@mui/material/Tooltip';
import { BookOpen, ChevronsUpDown } from 'lucide-react';
import { controlSizes, PickerField, SearchPopover } from '@rapid-cmi5/ui';
import type { Course } from '../../../state/store/repoManagerReducer';

const courseTitle = (course?: Course) =>
  course?.courseData?.courseTitle || course?.courseTitle;

export default function CourseSelector({
  availableCourses,
  currentCoursePath,
  currentRepo,
  disabled,
  onSelect,
}: {
  currentCoursePath?: string;
  currentRepo?: string;
  availableCourses: Course[];
  disabled?: boolean;
  onSelect: (coursePath: string) => void;
}) {
  const popupId = useId();
  const folderId = useId();
  const [anchor, setAnchor] = useState<HTMLInputElement | null>(null);
  const selected = availableCourses?.find(
    (course) => course.basePath === currentCoursePath,
  );
  const title = courseTitle(selected);
  const path = selected?.basePath;
  const placeholder = !currentRepo
    ? 'No Repo Selected'
    : availableCourses?.length
      ? 'Select Course'
      : 'No Courses Found';
  return (
    <>
      <Tooltip
        disableInteractive
        describeChild
        title={
          !anchor && path ? (
            <>
              {title && <div>{title}</div>}
              <div>{path}</div>
            </>
          ) : (
            ''
          )
        }
      >
        <PickerField data-testid="courses-selector">
          <BookOpen size={controlSizes.smallIcon} aria-hidden />
          <input
            id="courses"
            readOnly
            role="combobox"
            aria-label="Course Directory"
            aria-haspopup="dialog"
            aria-controls={anchor ? popupId : undefined}
            aria-expanded={Boolean(anchor)}
            value={title || path || ''}
            aria-describedby={path ? folderId : undefined}
            disabled={disabled || !availableCourses?.length}
            placeholder={placeholder}
            onClick={(event) => setAnchor(event.currentTarget)}
            onKeyDown={(event) => {
              if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
                event.preventDefault();
                setAnchor(event.currentTarget);
              }
            }}
          />
          <span hidden id={folderId} data-testid="course-folder">
            {path}
          </span>
          <ChevronsUpDown size={controlSizes.smallIcon} aria-hidden />
        </PickerField>
      </Tooltip>
      {anchor && (
        <SearchPopover
          id={popupId}
          label="Search courses"
          anchorEl={anchor}
          onClose={() => setAnchor(null)}
          selectedId={path}
          groups={[
            {
              items: availableCourses.map((course) => {
                const { basePath } = course;
                const title = courseTitle(course);
                return {
                  id: basePath,
                  label: title || basePath,
                  detail: title ? basePath : undefined,
                  onSelect: () => {
                    if (basePath !== path) onSelect(basePath);
                  },
                };
              }),
            },
          ]}
        />
      )}
    </>
  );
}
