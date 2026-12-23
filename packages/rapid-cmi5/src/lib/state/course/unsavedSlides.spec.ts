import { Operation } from '@rapid-cmi5/cmi5-build-common';
import { defaultCourseData } from '@rapid-cmi5/ui';

import { store } from '../store/store';
import { unsavedSlides } from './unsavedSlides';

const slide = (filepath: string) => ({
  slideTitle: filepath,
  filepath,
  content: `Stored ${filepath}`,
});

const { courseBuilder: initial } = store.getState();
const [block] = defaultCourseData.blocks;
const [au] = block.aus;
const courseBuilder = {
  ...initial,
  courseData: {
    ...defaultCourseData,
    blocks: [
      {
        ...block,
        aus: [
          { ...au, slides: [slide('a.md'), slide('b.md')] },
          { ...au, slides: [slide('c.md'), slide('d.md')] },
        ],
      },
    ],
  },
  courseOperations: {
    'c.md': Operation.Edit,
    'd.md': Operation.Delete,
  },
  currentBlockIndex: 0,
  currentAuIndex: 0,
  currentSlideIndex: 1,
};

it('gives the text in the editor and that of every changed slide', () => {
  expect(unsavedSlides({ courseBuilder }, 'Typed')).toEqual([
    { name: 'b.md', text: 'Typed', isOpen: true },
    { name: 'c.md', text: 'Stored c.md' },
  ]);
});

it('gives only the changed slides while no slide is open', () => {
  expect(unsavedSlides({ courseBuilder }, undefined)).toEqual([
    { name: 'c.md', text: 'Stored c.md' },
  ]);
});
