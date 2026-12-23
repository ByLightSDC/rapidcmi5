import { Marks, ScenarioId } from '@rapid-cmi5/storage-contract';

// The losses today's handler shows, by point and by the subject each outcome
// finds wrong with the state it is in, so that every other subject of that
// outcome, and any other state of this one, still has to pass.
// Each loss is named once and used by every point that shows it.

const emptyFile =
  'The file reopens empty, because the handler writes over it in place and the save stopped after cutting it short.';
const editedUnderOldName =
  'The edited slide reopens under its old name, because the save stopped between writing it and moving it.';
const mixedRevisions =
  'The save stopped between files, so the project reopens with some of them from before the save and some from it.';
const temporaryOnly =
  'The image reopens only under its temporary name, because the rename stopped after removing the old name.';
const emptyIndex =
  'The Git index reopens empty, because Git writes over it in place.';
const partlyStaged =
  'The Git index reopens with only part of the save staged, because each file is staged by its own write of the index.';
const indexBlocksOpening =
  'The project does not open, because Git cannot read the emptied index.';
const emptyObject =
  'A Git object reopens empty, because Git writes it in place and the save stopped before its bytes.';
const emptyBranch =
  'The branch reopens empty, so HEAD resolves to no commit, because Git writes over the ref in place.';
const temporaryLeft =
  'The temporary copy of the image is left beside it, because the rename stopped before removing it.';
const emptyTemporaryLeft =
  'An empty temporary copy of the image is left beside it, because the rename stopped after creating it.';
const emptyConfig =
  'The Git settings reopen empty, because Git writes over them in place when it stores the author.';

export const desktopMatrix: Record<ScenarioId, Record<string, Marks>> = {
  'slide-edit': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index #1': {},
    'killing after truncate .git/index #1': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #1': {},
    'killing after write .git/index #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/index #2': {},
    'killing after truncate .git/index #2': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #2': {},
    'killing after write .git/index #2': {},
  },
  'slide-rename': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'refusing rename contract/intro/opening.md to contract/intro/revised.md #1':
      {
        whole: {
          'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
        },
      },
    'killing after rename contract/intro/opening.md to contract/intro/revised.md #1':
      {
        'one revision': {
          'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/index #1': {},
    'killing after truncate .git/index #1': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #1': {},
    'killing after write .git/index #1': {
      index: {
        'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'refusing listing .git/objects/37 #1': {
      index: {
        'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'killing after listing .git/objects/37 #1': {
      index: {
        'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'refusing truncate .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        index: {
          'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
            partlyStaged,
        },
      },
    'killing after truncate .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        index: {
          'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
            partlyStaged,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        index: {
          'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
            partlyStaged,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        index: {
          'an index from neither revision: contract/intro/revised.md staged at 1d86fba':
            partlyStaged,
        },
      },
    'refusing truncate .git/index #2': {},
    'killing after truncate .git/index #2': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #2': {},
    'killing after write .git/index #2': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 374fe9c, contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'refusing truncate .git/index #3': {},
    'killing after truncate .git/index #3': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #3': {},
    'killing after write .git/index #3': {},
  },
  'new-lesson': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {},
    'refusing listing contract/second #1': {},
    'killing after listing contract/second #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/second/slide-1.md #1': {
      whole: {
        'contract/second/slide-1.md is empty': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/second/slide-1.md #1': {
      whole: {
        'contract/second/slide-1.md is empty': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index #1': {},
    'killing after truncate .git/index #1': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #1': {},
    'killing after write .git/index #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/index #2': {},
    'killing after truncate .git/index #2': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #2': {},
    'killing after write .git/index #2': {
      index: {
        'an index from neither revision: contract/second/slide-1.md staged at c120718':
          partlyStaged,
      },
    },
    'refusing listing .git/objects/bd #1': {
      index: {
        'an index from neither revision: contract/second/slide-1.md staged at c120718':
          partlyStaged,
      },
    },
    'killing after listing .git/objects/bd #1': {
      index: {
        'an index from neither revision: contract/second/slide-1.md staged at c120718':
          partlyStaged,
      },
    },
    'refusing truncate .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        index: {
          'an index from neither revision: contract/second/slide-1.md staged at c120718':
            partlyStaged,
        },
      },
    'killing after truncate .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        index: {
          'an index from neither revision: contract/second/slide-1.md staged at c120718':
            partlyStaged,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        index: {
          'an index from neither revision: contract/second/slide-1.md staged at c120718':
            partlyStaged,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        index: {
          'an index from neither revision: contract/second/slide-1.md staged at c120718':
            partlyStaged,
        },
      },
    'refusing truncate .git/index #3': {},
    'killing after truncate .git/index #3': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #3': {},
    'killing after write .git/index #3': {},
  },
  'image-paste': {
    'refusing truncate contract/intro/Assets/Images/photo.png #1': {},
    'killing after truncate contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png is empty': emptyFile,
      },
    },
    'refusing write contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png is empty': emptyFile,
      },
    },
    'killing after write contract/intro/Assets/Images/photo.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/56 #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .git/objects/56 #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/index #1': {},
    'killing after truncate .git/index #1': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #1': {},
    'killing after write .git/index #1': {},
  },
  'case-rename': {
    'refusing truncate contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
    'killing after truncate contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is empty':
            emptyTemporaryLeft,
        },
      },
    'refusing write contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is empty':
          emptyTemporaryLeft,
      },
    },
    'killing after write contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing delete contract/intro/Assets/Images/diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after delete contract/intro/Assets/Images/diagram.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'refusing truncate contract/intro/Assets/Images/Diagram.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after truncate contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png is empty': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'refusing write contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png is empty': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after write contract/intro/Assets/Images/Diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'refusing delete contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after delete contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
  },
  'slide-delete': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {},
    'refusing delete contract/intro/closing.md #1': {},
    'killing after delete contract/intro/closing.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index #1': {},
    'killing after truncate .git/index #1': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #1': {},
    'killing after write .git/index #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/index #2': {},
    'killing after truncate .git/index #2': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #2': {},
    'killing after write .git/index #2': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 2479cf5':
          partlyStaged,
      },
    },
    'refusing truncate .git/index #3': {},
    'killing after truncate .git/index #3': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #3': {},
    'killing after write .git/index #3': {},
  },
  commit: {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is empty': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      whole: {
        'contract/RC5.yaml is empty': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index #1': {},
    'killing after truncate .git/index #1': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #1': {},
    'killing after write .git/index #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/index #2': {},
    'killing after truncate .git/index #2': {
      opens: {
        'Could not read status for project.': indexBlocksOpening,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .git/index #2': {},
    'killing after write .git/index #2': {},
    'refusing truncate .git/config #1': {},
    'killing after truncate .git/config #1': {
      untouched: {
        '.git/config is empty': emptyConfig,
      },
    },
    'refusing write .git/config #1': {},
    'killing after write .git/config #1': {},
    'refusing truncate .git/config #2': {},
    'killing after truncate .git/config #2': {
      untouched: {
        '.git/config is empty': emptyConfig,
      },
    },
    'refusing write .git/config #2': {},
    'killing after write .git/config #2': {},
    'refusing listing .git/objects/28 #1': {},
    'killing after listing .git/objects/28 #1': {},
    'refusing truncate .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after truncate .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing listing .git/objects/12 #1': {},
    'killing after listing .git/objects/12 #1': {},
    'refusing truncate .git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after truncate .git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing listing .git/objects/36 #1': {},
    'killing after listing .git/objects/36 #1': {},
    'refusing truncate .git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after truncate .git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing listing .git/objects/d1 #1': {},
    'killing after listing .git/objects/d1 #1': {},
    'refusing truncate .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'killing after truncate .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7 is empty':
            emptyObject,
        },
      },
    'refusing write .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7 is empty':
            emptyObject,
        },
      },
    'killing after write .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'refusing truncate .git/refs/heads/main #1': {},
    'killing after truncate .git/refs/heads/main #1': {
      git: {
        'HEAD: refs/heads/main holds "" instead of a commit id': emptyBranch,
      },
    },
    'refusing write .git/refs/heads/main #1': {},
    'killing after write .git/refs/heads/main #1': {},
  },
};
