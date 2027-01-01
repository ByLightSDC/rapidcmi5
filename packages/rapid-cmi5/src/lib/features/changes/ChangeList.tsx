import { Box, ButtonBase, List, ListItem, Typography } from '@mui/material';
import { reviewLayout } from '@rapid-cmi5/ui';
import type {
  ChangeKind,
  ChangeRow,
  ProjectChanges,
} from '../../services/git/projectChanges';

export const changeNames: Record<ChangeKind, string> = {
  added: 'New',
  edited: 'Edited',
  removed: 'Removed',
  renamed: 'Renamed',
  moved: 'Moved',
  order: 'Moved',
};

export function changeTitle(row: ChangeRow) {
  if (row.kind === 'course') {
    if (row.settings?.length)
      return row.settings
        .map((name) => (name === 'Theme' ? 'Player appearance' : name))
        .join(', ');
    if (row.oldTitle) return 'Course title';
    return row.changes.includes('added')
      ? 'New course'
      : row.changes.includes('removed')
        ? 'Removed course'
        : 'Course settings';
  }
  if (row.kind === 'lesson') return 'Lesson details';
  if (row.kind === 'block') return 'Lesson group';
  if (row.kind === 'file') return row.path.split('/').pop() || row.title;
  return row.title;
}

export function changeGroups(result: ProjectChanges) {
  const groups = result.courses.flatMap((course) => {
    const prefix = result.courses.length > 1 ? course.title + ' · ' : '';
    return course.lessons.map((lesson) => ({
      id: course.path + '/' + lesson.path,
      name: prefix + lesson.title,
      items: lesson.rows.map((row) => ({ row, course, lesson })),
    }));
  });
  const other = [
    ...result.courses.flatMap((course) =>
      course.rows.map((row) => ({ row, course })),
    ),
    ...result.files.map((row) => ({ row })),
  ];
  return [
    ...groups,
    ...(other.length
      ? [{ id: 'whole', name: 'Whole course', items: other }]
      : []),
  ];
}

type Groups = ReturnType<typeof changeGroups>;
export type SelectedChange = {
  row: ChangeRow;
  course?: ProjectChanges['courses'][number];
  lesson?: ProjectChanges['courses'][number]['lessons'][number];
};

export function suggestedText(items: SelectedChange[]) {
  const slides = items.filter(({ row }) => row.kind === 'slide');
  const focus = [...slides, ...items.filter(({ row }) => row.kind !== 'slide')];
  const changes = focus.slice(0, 3).map(({ row }, index) => {
    const kind = row.changes[0];
    const verb = kind === 'added' ? 'Added' : changeNames[kind];
    const title =
      row.kind === 'lesson' || row.kind === 'block'
        ? row.title
        : changeTitle(row);
    return (index ? verb.toLowerCase() : verb) + ' ' + title;
  });
  if (focus.length > changes.length)
    changes.push('and ' + (focus.length - changes.length) + ' more');
  return changes.join(', ');
}

export function ChangeList({
  groups,
  selected,
  select,
  multiple,
}: {
  groups: Groups;
  selected?: string;
  select: (id: string) => void;
  multiple: boolean;
}) {
  return (
    <>
      {groups.map((group) => (
        <Box component="section" key={group.id}>
          <Typography component="h3" sx={reviewLayout.label}>
            {group.name}
          </Typography>
          <List disablePadding>
            {group.items.map((item: SelectedChange) => {
              const { row, course } = item;
              const title =
                row.kind === 'block' && course?.multipleGroups
                  ? row.title
                  : changeTitle(row);
              return (
                <ListItem key={row.id} disablePadding>
                  <ButtonBase
                    aria-current={row.id === selected ? 'true' : undefined}
                    title={row.path}
                    onClick={() => select(row.id)}
                    sx={reviewLayout.row}
                  >
                    <span>
                      {multiple &&
                        group.id === 'whole' &&
                        course &&
                        course.title + ' · '}
                      {title}
                    </span>
                    <Typography
                      component="span"
                      variant="caption"
                      color="text.secondary"
                    >
                      {[
                        ...new Set(
                          row.changes.map((kind) => changeNames[kind]),
                        ),
                      ].join(', ')}
                    </Typography>
                  </ButtonBase>
                </ListItem>
              );
            })}
          </List>
        </Box>
      ))}
    </>
  );
}

export function changedAfterReview(
  paths: readonly string[],
  items: SelectedChange[],
) {
  const names = paths.slice(0, 2).map((path) => {
    const found =
      items.find(
        ({ row }) =>
          row.kind === 'slide' &&
          (row.path === path ||
            row.before?.path === path ||
            row.after?.path === path),
      ) ?? items.find(({ row }) => row.kind === 'course' && row.path === path);
    return found ? changeTitle(found.row) : path;
  });
  const subject =
    paths.length > 2
      ? names.join(', ') + ' and ' + (paths.length - 2) + ' more'
      : names.join(' and ');
  return (
    subject +
    ' changed after this list was shown. Nothing was committed. Check ' +
    (paths.length === 1 ? 'it' : 'them') +
    ', then commit again.'
  );
}
