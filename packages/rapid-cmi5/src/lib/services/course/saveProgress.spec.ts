import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';
import { defaultCourseData } from '@rapid-cmi5/ui';
import { applyMove, isInside } from './saveProgress';

it.each([
  ['the folder itself', 'voyage', 'voyage'],
  ['a file below it', 'voyage', 'voyage/map/start.md'],
  ['./ in front', 'voyage', './voyage/map'],
  ['/ in front', 'voyage', '/voyage/map'],
  ['./ in front of the folder', './voyage', 'voyage/map'],
  ['a parent component that stays inside', 'voyage', 'voyage/map/../trail'],
  ['a parent component that leads into it', 'voyage', 'other/../voyage/map'],
  ['a folder named ..hills', 'voyage', 'voyage/..hills/start.md'],
  ['a course folder named ..hills', '..hills', '..hills/map'],
  ['a name with a backslash below it', 'voyage', 'voyage/coast\\west/map'],
  ['a folder with a backslash in its name', 'voyage\\old', 'voyage\\old/map'],
  ['the project folder', '', 'voyage/map'],
])('counts %s as inside', (_name, folder, path) => {
  expect(isInside(folder, path)).toBe(true);
});

it.each([
  ['another folder', 'voyage', 'other/map'],
  ['a longer name', 'voyage', 'voyages/map'],
  ['the parent folder', 'copies/voyage', 'copies'],
  ['a path that leaves the project', 'voyage', '../voyage/map/start.md'],
  ['a path that leaves it after /', 'voyage', '/../voyage/map'],
  ['a path that leaves the folder', 'voyage', 'voyage/../other/map'],
  ['a sibling with a backslash in its name', 'voyage', 'voyage\\old/map'],
  ['a path with only backslashes', 'voyage', 'voyage\\map\\start.md'],
  ['a path above the project folder', '', '../voyage'],
])('counts %s as outside', (_name, folder, path) => {
  expect(isInside(folder, path)).toBe(false);
});

it.each([
  ['voyage/..hills', 'journey/..hills'],
  ['./voyage/map', 'journey/map'],
  ['voyage/coast\\west/map', 'journey/coast\\west/map'],
  ['voyage\\map', 'voyage\\map'],
  ['../voyage/map', '../voyage/map'],
])('moves %s to %s with its folder', (dirPath, expected) => {
  const courseData = {
    blocks: [{ blockName: '', aus: [{ auName: '', dirPath, slides: [] }] }],
  } as unknown as CourseData;
  applyMove(
    { courseData, courseOperations: {} },
    { from: 'voyage', to: 'journey' },
  );
  expect(courseData.blocks[0].aus[0].dirPath).toBe(expected);
});

it('moves the edited slides with their folder', () => {
  const editor = {
    courseData: { ...defaultCourseData, blocks: [] },
    courseOperations: {},
    editedSlides: ['voyage/map/start.md', 'other/map/start.md'],
  };
  applyMove(editor, { from: 'voyage', to: 'journey' });
  expect(editor.editedSlides).toEqual([
    'journey/map/start.md',
    'other/map/start.md',
  ]);
});

it.each([Operation.Add, Operation.Edit])(
  'keeps a pending %s when a deletion reaches the same path',
  (operation) => {
    const from = 'voyage/map/start.md';
    const to = 'voyage/map/port.md';
    for (const courseOperations of [
      { [to]: operation, [from]: Operation.Delete },
      { [from]: operation, [to]: Operation.Delete },
    ]) {
      const editor = {
        courseData: { ...defaultCourseData, blocks: [] },
        courseOperations,
      };
      applyMove(editor, { from, to });
      expect(editor.courseOperations[to]).toBe(operation);
    }
  },
);
