import { CourseData } from '@rapid-cmi5/cmi5-build-common';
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
  ['Windows separators', 'copies/voyage', 'copies\\voyage\\map\\start.md'],
  ['mixed separators', 'copies/voyage', '.\\copies/voyage\\..hills'],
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
  ['a Windows path that leaves the project', 'voyage', '..\\voyage\\map'],
  ['a Windows path that leaves it after \\', 'voyage', '\\..\\voyage\\map'],
  ['a Windows path that leaves the folder', 'voyage', 'voyage\\..\\other'],
  // The file helpers resolve the parts between slashes first.
  ['mixed separators', 'voyage', 'voyage/a\\b/../../other'],
  ['a path above the project folder', '', '../voyage'],
])('counts %s as outside', (_name, folder, path) => {
  expect(isInside(folder, path)).toBe(false);
});

it.each([
  ['voyage/..hills', 'journey/..hills'],
  ['./voyage/map', 'journey/map'],
  ['voyage\\map', 'journey/map'],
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
