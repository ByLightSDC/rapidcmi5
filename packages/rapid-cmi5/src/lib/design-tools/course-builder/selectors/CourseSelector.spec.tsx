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
  fireEvent.mouseDown(field());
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
      availableCourses={[maps, routes]}
    />,
  );
  expect(field().value).toBe('routes');

  rerender(
    <CourseSelector
      currentRepo="workshop"
      currentCoursePath="routes"
      availableCourses={[maps]}
    />,
  );

  expect(field().value).toBe('');
});
