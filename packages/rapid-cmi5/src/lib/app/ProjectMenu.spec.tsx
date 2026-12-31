import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProjectMenu, type ProjectMenuProps } from './ProjectMenu';

const maps = { basePath: 'maps', courseTitle: 'Finding a route' };
const routes = { basePath: 'routes', courseTitle: 'Finding a route' };
const select = jest.fn();
const actions = {
  projectId: 'workshop',
  projectName: 'Workshop',
  tools: [],
  isPressed: () => false,
  onTool: jest.fn(),
  onRecentProjects: jest.fn(),
  onSettings: jest.fn(),
  onShortcuts: jest.fn(),
  onProjectSettings: jest.fn(),
  onDeleteProject: jest.fn(),
  onCloseProject: jest.fn(),
  backupAction: null,
};
const course = {
  courses: [maps, routes],
  askFile: async () => true,
  discard: jest.fn(),
  discardReason: undefined,
  path: 'maps',
  title: maps.courseTitle,
  reason: undefined,
  retry: undefined,
  select,
  create: jest.fn(),
  remove: jest.fn(),
  rename: () => <div />,
};
function menu(change: Partial<ProjectMenuProps['course']> = {}) {
  return <ProjectMenu {...actions} course={{ ...course, ...change }} />;
}
const button = () => screen.getByRole('button', { name: /^Course menu, / });
const row = (name: string) => screen.getByRole('menuitem', { name });
const switchCourse = () => {
  fireEvent.click(button());
  fireEvent.click(row('Switch course'));
};
it('keeps the title and folder until a switch succeeds', async () => {
  render(menu());
  const trigger = button();
  expect(trigger).toHaveAttribute('title', maps.courseTitle);
  expect(trigger).toHaveAccessibleDescription('maps');
  switchCourse();
  expect(screen.queryByRole('textbox')).toBeNull();
  const options = screen.getAllByRole('menuitemradio', {
    name: maps.courseTitle,
  });
  expect(options[0]).toHaveAccessibleDescription('maps');
  expect(options[0]).toHaveAttribute('aria-checked', 'true');
  expect(options[1]).toHaveAccessibleDescription('routes');
  fireEvent.click(options[1]);
  expect(select).toHaveBeenCalledWith('routes');
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveTextContent(maps.courseTitle);
  expect(trigger).toHaveAccessibleDescription('maps');
});
it('closes on an outside change and offers retry for a single broken course', async () => {
  const { rerender } = render(menu());
  switchCourse();
  rerender(
    menu({
      path: undefined,
      title: 'routes',
      retry: 'routes',
      courses: [routes],
    }),
  );
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  fireEvent.click(button());
  expect(screen.queryByText('Switch course')).toBeNull();
  expect(screen.queryByText('Rename course')).toBeNull();
  expect(screen.queryByText('Delete course…')).toBeNull();
  fireEvent.click(row('Retry'));
  expect(select).toHaveBeenLastCalledWith('routes');
  rerender(menu({ path: undefined, title: undefined, courses: [] }));
  await waitFor(() => expect(button()).toHaveTextContent('Workshop'));
});
it('explains why the only course cannot be deleted', () => {
  render(menu({ courses: [maps] }));
  fireEvent.click(button());
  expect(row('Delete course…')).toHaveAttribute('aria-disabled', 'true');
  expect(row('Delete course…')).toHaveAccessibleDescription(
    /Create another course/,
  );
});
it('filters titles and folders, returns one level at a time and restores focus', async () => {
  const user = userEvent.setup();
  render(
    menu({
      courses: [
        maps,
        routes,
        { basePath: 'unreadable', isUnreadable: true },
        ...Array.from({ length: 5 }, (_, i) => ({ basePath: 'other' + i })),
      ],
    }),
  );
  const trigger = button();
  switchCourse();
  expect(
    screen.getByRole('menuitemradio', { name: 'unreadable' }),
  ).toBeTruthy();
  expect(screen.getByRole('textbox')).toHaveFocus();
  await user.keyboard('route');
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(2);
  await user.keyboard('s{ArrowDown}');
  expect(screen.getByRole('menuitemradio')).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(row('Switch course')).toHaveFocus();
  await user.keyboard('{End}');
  expect(row('Delete project…')).toHaveFocus();
  await user.keyboard('{Home}n');
  expect(row('New course')).toHaveFocus();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('names both groups and blocks mutations during read-only access', () => {
  render(<ProjectMenu {...actions} course={course} readOnly />);
  fireEvent.click(button());
  expect(screen.getByRole('group', { name: 'Course' })).toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Project · Workshop' }),
  ).toBeInTheDocument();
  for (const name of [
    'Rename course',
    'New course',
    'Discard unsaved changes',
    'Delete course…',
    'Delete project…',
  ]) {
    expect(row(name)).toHaveAttribute('aria-disabled', 'true');
    expect(row(name)).toHaveAccessibleDescription('This project is read-only');
  }
  expect(row('Switch course')).toHaveAccessibleDescription('2 courses');
  fireEvent.click(row('Switch course'));
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(2);
});

it('explains why an incomplete save blocks discarding edits', () => {
  const reason = 'Finish saving before discarding changes';
  render(menu({ discardReason: reason }));
  fireEvent.click(button());
  const discard = row('Discard unsaved changes');
  expect(discard).toHaveAttribute('aria-disabled', 'true');
  expect(discard).toHaveAccessibleDescription(reason);
  fireEvent.click(discard);
  expect(course.discard).not.toHaveBeenCalled();
});
