import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import CourseSelector from './CourseSelector';

const maps = { basePath: 'maps', courseData: null };
const routes = { basePath: 'routes', courseData: null };

function field() {
  return screen.getByRole<HTMLInputElement>('combobox', {
    name: 'Course Directory',
  });
}

it('names the open course after a switch the author cancels', () => {
  const onSelect = jest.fn();
  const { rerender } = render(
    <CourseSelector
      currentRepo="workshop"
      availableCourses={[]}
      onSelect={onSelect}
    />,
  );
  expect(field().value).toBe('');
  rerender(
    <CourseSelector
      currentRepo="workshop"
      currentCoursePath="maps"
      availableCourses={[maps, routes]}
      onSelect={onSelect}
    />,
  );

  // The parent keeps the open course, as it does when the author cancels.
  fireEvent.click(field());
  fireEvent.click(screen.getByRole('option', { name: 'routes' }));
  expect(onSelect).toHaveBeenCalledWith('routes');
  fireEvent.blur(field());

  expect(field().value).toBe('maps');
});

it('is empty once the open course leaves the list', () => {
  const { rerender } = render(
    <CourseSelector
      currentRepo="workshop"
      currentCoursePath="routes"
      onSelect={jest.fn()}
      availableCourses={[maps, routes]}
    />,
  );
  expect(field().value).toBe('routes');

  rerender(
    <CourseSelector
      currentRepo="workshop"
      currentCoursePath="routes"
      onSelect={jest.fn()}
      availableCourses={[maps]}
    />,
  );

  expect(field().value).toBe('');
});

it('shows the title and distinguishes equal titles by folder', async () => {
  const onSelect = jest.fn();
  render(
    <CourseSelector
      currentRepo="workshop"
      currentCoursePath="maps"
      availableCourses={[
        { basePath: 'maps', courseTitle: 'Finding a route' },
        { basePath: 'plans', courseTitle: 'Finding a route' },
        { basePath: 'unreadable', isUnreadable: true },
      ]}
      onSelect={onSelect}
    />,
  );
  expect(field().value).toBe('Finding a route');
  expect(field()).toHaveAccessibleDescription('maps');
  fireEvent.mouseOver(field());
  const tip = await screen.findByRole('tooltip');
  expect(tip.textContent).toContain('Finding a route');
  expect(tip.textContent).toContain('maps');
  fireEvent.click(field());
  expect(screen.getByRole('option', { name: 'unreadable' })).toBeTruthy();
  const matches = screen.getAllByRole('option', { name: 'Finding a route' });
  expect(matches).toHaveLength(2);
  expect(matches[0]).toHaveAccessibleDescription('maps');
  expect(matches[1]).toHaveAccessibleDescription('plans');
  const search = screen.getByPlaceholderText('Search courses');
  fireEvent.change(search, { target: { value: 'plans' } });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.click(screen.getByRole('option', { name: 'Finding a route' }));
  expect(onSelect).toHaveBeenCalledWith('plans');
});
