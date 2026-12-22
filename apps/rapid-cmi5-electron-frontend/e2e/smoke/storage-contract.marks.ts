import { Marks, ScenarioId } from '@rapid-cmi5/storage-contract';

// The losses today's browser storage and picked folder show, by point and by
// the subject each outcome finds wrong, so that every other subject of that
// outcome still has to pass. Each loss is named once and used by every point
// that shows it.

const emptyFile =
  'The file reopens empty, because storage writes over it in place and the save stopped after cutting it short.';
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
const manifestEmptied =
  'The course does not open, because its manifest reopens empty.';
const statusUnread =
  'The editor warns that it cannot read the Git status, because the index reopens empty.';
const emptyObject =
  'A Git object reopens empty, because Git writes it in place and the save stopped before its bytes.';
const emptyBranch =
  'The branch reopens empty, so HEAD resolves to no commit, because Git writes over the ref in place.';
const emptyConfig =
  'The Git settings reopen empty, because Git writes over them in place when it stores the author.';
const temporaryLeft =
  'The temporary copy of the image is left beside it, because the rename stopped before removing it.';
const emptyTemporaryLeft =
  'An empty temporary copy of the image is left beside it, because the rename stopped after creating it.';
const removalReportedSaved =
  'The author is told the save worked while the deleted slide reopens, because the refused change to its folder is not reported.';

export const browserMatrix: Record<ScenarioId, Record<string, Marks>> = {
  'slide-edit': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing metadata contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/intro/opening.md #1': {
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
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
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
    'refusing metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/index #1': {},
    'killing after truncate .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
    'refusing metadata .rapid-git/index #1': {},
    'killing after metadata .rapid-git/index #1': {},
  },
  'slide-rename': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': editedUnderOldName,
      },
    },
    'refusing metadata contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': editedUnderOldName,
      },
    },
    'killing after metadata contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': editedUnderOldName,
      },
    },
    'refusing listing contract/intro #1': {
      whole: {
        'contract/intro/opening.md': editedUnderOldName,
      },
    },
    'killing after listing contract/intro #1': {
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
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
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
    'refusing metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
      git: {
        'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca': emptyObject,
      },
    },
    'refusing metadata .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/index #1': {},
    'killing after truncate .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 374fe9c, contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'refusing metadata .rapid-git/index #1': {},
    'killing after metadata .rapid-git/index #1': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 374fe9c, contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'refusing truncate .rapid-git/index #2': {},
    'killing after truncate .rapid-git/index #2': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #2': {},
    'killing after write .rapid-git/index #2': {},
    'refusing metadata .rapid-git/index #2': {},
    'killing after metadata .rapid-git/index #2': {},
  },
  'new-lesson': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {},
    'refusing metadata contract/intro/opening.md #1': {},
    'killing after metadata contract/intro/opening.md #1': {},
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
        'contract/second/slide-1.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/second/slide-1.md #1': {
      whole: {
        'contract/second/slide-1.md': emptyFile,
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
    'refusing metadata contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/second/slide-1.md #1': {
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
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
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
    'refusing metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533': emptyObject,
        },
      },
    'refusing listing .rapid-git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
      git: {
        'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533': emptyObject,
      },
    },
    'refusing write .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/index #1': {},
    'killing after truncate .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
    'refusing metadata .rapid-git/index #1': {},
    'killing after metadata .rapid-git/index #1': {},
  },
  'image-paste': {
    'refusing truncate contract/intro/Assets/Images/photo.png #1': {},
    'killing after truncate contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png': emptyFile,
      },
    },
    'refusing write contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png': emptyFile,
      },
    },
    'killing after write contract/intro/Assets/Images/photo.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing metadata contract/intro/Assets/Images/photo.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/intro/Assets/Images/photo.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/56 #1': {},
    'killing after listing .rapid-git/objects/56 #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {},
    'killing after truncate .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {},
    'killing after metadata .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/index #1': {},
    'killing after truncate .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
    'refusing metadata .rapid-git/index #1': {},
    'killing after metadata .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #2': {},
    'killing after truncate .rapid-git/index #2': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #2': {},
    'killing after write .rapid-git/index #2': {},
    'refusing metadata .rapid-git/index #2': {},
    'killing after metadata .rapid-git/index #2': {},
  },
  'case-rename': {
    'refusing truncate contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
    'killing after truncate contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming':
            emptyTemporaryLeft,
        },
      },
    'refusing write contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming':
          emptyTemporaryLeft,
      },
    },
    'killing after write contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
        },
      },
    'refusing metadata contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after metadata contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
        },
      },
    'refusing listing contract/intro/Assets/Images #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after listing contract/intro/Assets/Images #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing truncate contract/intro/Assets/Images/Diagram.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after truncate contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing write contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after write contract/intro/Assets/Images/Diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing metadata contract/intro/Assets/Images/Diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after metadata contract/intro/Assets/Images/Diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing listing contract/intro/Assets/Images #2': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after listing contract/intro/Assets/Images #2': {},
  },
  'slide-delete': {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {},
    'refusing metadata contract/intro/opening.md #1': {},
    'killing after metadata contract/intro/opening.md #1': {},
    'refusing listing contract/intro #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from before the save, the index from the save':
          mixedRevisions,
      },
      receipt: {
        'contract/intro/closing.md': removalReportedSaved,
      },
    },
    'killing after listing contract/intro #1': {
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
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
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
    'refusing metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/index #1': {},
    'killing after truncate .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 2479cf5':
          partlyStaged,
      },
    },
    'refusing metadata .rapid-git/index #1': {},
    'killing after metadata .rapid-git/index #1': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 2479cf5':
          partlyStaged,
      },
    },
    'refusing truncate .rapid-git/index #2': {},
    'killing after truncate .rapid-git/index #2': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #2': {},
    'killing after write .rapid-git/index #2': {},
    'refusing metadata .rapid-git/index #2': {},
    'killing after metadata .rapid-git/index #2': {},
  },
  commit: {
    'refusing truncate contract/intro/opening.md #1': {},
    'killing after truncate contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after write contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing metadata contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/intro/opening.md #1': {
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
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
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
    'refusing metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after metadata contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .rapid-git/index #1': {},
    'killing after truncate .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
    'refusing metadata .rapid-git/index #1': {},
    'killing after metadata .rapid-git/index #1': {},
    'refusing truncate .rapid-git/config #1': {},
    'killing after truncate .rapid-git/config #1': {
      untouched: {
        '.rapid-git/config': emptyConfig,
      },
    },
    'refusing write .rapid-git/config #1': {},
    'killing after write .rapid-git/config #1': {},
    'refusing metadata .rapid-git/config #1': {},
    'killing after metadata .rapid-git/config #1': {},
    'refusing truncate .rapid-git/config #2': {},
    'killing after truncate .rapid-git/config #2': {
      untouched: {
        '.rapid-git/config': emptyConfig,
      },
    },
    'refusing write .rapid-git/config #2': {},
    'killing after write .rapid-git/config #2': {},
    'refusing metadata .rapid-git/config #2': {},
    'killing after metadata .rapid-git/config #2': {},
    'refusing listing .rapid-git/objects/28 #1': {},
    'killing after listing .rapid-git/objects/28 #1': {},
    'refusing truncate .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after truncate .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing metadata .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after metadata .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing listing .rapid-git/objects/12 #1': {},
    'killing after listing .rapid-git/objects/12 #1': {},
    'refusing truncate .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after truncate .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing metadata .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after metadata .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing listing .rapid-git/objects/36 #1': {},
    'killing after listing .rapid-git/objects/36 #1': {},
    'refusing truncate .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after truncate .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing metadata .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after metadata .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing listing .rapid-git/objects/d1 #1': {},
    'killing after listing .rapid-git/objects/d1 #1': {},
    'refusing truncate .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'killing after truncate .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7': emptyObject,
        },
      },
    'killing after write .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'refusing metadata .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'killing after metadata .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'refusing truncate .rapid-git/refs/heads/main #1': {},
    'killing after truncate .rapid-git/refs/heads/main #1': {
      git: {
        HEAD: emptyBranch,
      },
    },
    'refusing write .rapid-git/refs/heads/main #1': {},
    'killing after write .rapid-git/refs/heads/main #1': {},
    'refusing metadata .rapid-git/refs/heads/main #1': {},
    'killing after metadata .rapid-git/refs/heads/main #1': {},
  },
};

export const pickedMatrix: Record<ScenarioId, Record<string, Marks>> = {
  'slide-edit': {
    'refusing open contract/intro/opening.md #1': {},
    'refusing truncate contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing commit contract/intro/opening.md #2': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after commit contract/intro/opening.md #2': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {},
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #2': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #2': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing open .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {},
  },
  'slide-rename': {
    'refusing open contract/intro/opening.md #1': {},
    'refusing truncate contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing commit contract/intro/opening.md #2': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after commit contract/intro/opening.md #2': {
      whole: {
        'contract/intro/opening.md': editedUnderOldName,
      },
    },
    'refusing delete contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': editedUnderOldName,
      },
    },
    'killing after delete contract/intro/opening.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing contract/intro/revised.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing contract/intro/revised.md #1': {
      whole: {
        'contract/intro/revised.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/intro/revised.md #1': {
      whole: {
        'contract/intro/revised.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/intro/revised.md #1': {
      whole: {
        'contract/intro/revised.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/intro/revised.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {},
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #2': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #2': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca': emptyObject,
        },
      },
    'refusing listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 374fe9c53f880c75b7ca03cec3c4727ee9c6efca': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing open .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 374fe9c, contract/intro/revised.md staged at 1d86fba':
          partlyStaged,
      },
    },
    'refusing truncate .rapid-git/index #2': {},
    'refusing commit .rapid-git/index #3': {},
    'killing after commit .rapid-git/index #3': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #2': {},
    'refusing commit .rapid-git/index #4': {},
    'killing after commit .rapid-git/index #4': {},
  },
  'new-lesson': {
    'refusing open contract/intro/opening.md #1': {},
    'refusing truncate contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing commit contract/intro/opening.md #2': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after commit contract/intro/opening.md #2': {},
    'refusing listing contract/second #1': {},
    'killing after listing contract/second #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing contract/second/slide-1.md #1': {
      whole: {
        'contract/second/slide-1.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/second/slide-1.md #1': {
      whole: {
        'contract/second/slide-1.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/second/slide-1.md #1': {
      whole: {
        'contract/second/slide-1.md': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {},
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #2': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #2': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533': emptyObject,
        },
      },
    'refusing listing .rapid-git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object bd838ad4cac23a1232ff9f75b3f161ea3c40e533': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object c12071833910e3c7535ad380e5e7141d7f4aeef8': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing open .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {},
  },
  'image-paste': {
    'refusing listing contract/intro/Assets/Images/photo.png #1': {},
    'killing after listing contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png': emptyFile,
      },
    },
    'refusing write contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png': emptyFile,
      },
    },
    'refusing commit contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png': emptyFile,
      },
    },
    'killing after commit contract/intro/Assets/Images/photo.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/56 #1': {},
    'killing after listing .rapid-git/objects/56 #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {},
    'killing after listing .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        git: {
          'object 5683d6e129f74d8317f2bee302bbdb9ee69940f9': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing open .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {},
  },
  'case-rename': {
    'refusing listing contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
    'killing after listing contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming':
            emptyTemporaryLeft,
        },
      },
    'refusing write contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming':
          emptyTemporaryLeft,
      },
    },
    'refusing commit contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming':
          emptyTemporaryLeft,
      },
    },
    'killing after commit contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
        },
      },
    'refusing delete contract/intro/Assets/Images/diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after delete contract/intro/Assets/Images/diagram.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing listing contract/intro/Assets/Images/Diagram.png #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after listing contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing write contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing commit contract/intro/Assets/Images/Diagram.png #1': {
      whole: {
        'contract/intro/Assets/Images/Diagram.png': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after commit contract/intro/Assets/Images/Diagram.png #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'refusing delete contract/intro/Assets/Images/.diagram.png.renaming #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming': temporaryLeft,
      },
    },
    'killing after delete contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
  },
  'slide-delete': {
    'refusing open contract/intro/opening.md #1': {},
    'refusing truncate contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing commit contract/intro/opening.md #2': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after commit contract/intro/opening.md #2': {},
    'refusing delete contract/intro/closing.md #1': {},
    'killing after delete contract/intro/closing.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {},
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #2': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #2': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 2479cf59d8f28bdaaa66b416735dc02d30cbe0b2': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing open .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {
      index: {
        'an index from neither revision: contract/RC5.yaml staged at 2479cf5':
          partlyStaged,
      },
    },
    'refusing truncate .rapid-git/index #2': {},
    'refusing commit .rapid-git/index #3': {},
    'killing after commit .rapid-git/index #3': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #2': {},
    'refusing commit .rapid-git/index #4': {},
    'killing after commit .rapid-git/index #4': {},
  },
  commit: {
    'refusing open contract/intro/opening.md #1': {},
    'refusing truncate contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing write contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'refusing commit contract/intro/opening.md #2': {
      whole: {
        'contract/intro/opening.md': emptyFile,
      },
    },
    'killing after commit contract/intro/opening.md #2': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/RC5.yaml #1': {},
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #2': {
      opens: {
        'the editor showed no course': manifestEmptied,
      },
      whole: {
        'contract/RC5.yaml': emptyFile,
      },
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #2': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
        git: {
          'object 1d86fba4bcc292f60de21df4bd90148fa137def5': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing open .rapid-git/index #1': {},
    'refusing truncate .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
      index: {
        'the index: the index has 0 bytes': emptyIndex,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {},
    'refusing open .rapid-git/config #1': {},
    'refusing truncate .rapid-git/config #1': {},
    'refusing commit .rapid-git/config #1': {},
    'killing after commit .rapid-git/config #1': {
      untouched: {
        '.rapid-git/config': emptyConfig,
      },
    },
    'refusing write .rapid-git/config #1': {},
    'refusing commit .rapid-git/config #2': {},
    'killing after commit .rapid-git/config #2': {},
    'refusing truncate .rapid-git/config #2': {},
    'refusing commit .rapid-git/config #3': {},
    'killing after commit .rapid-git/config #3': {
      untouched: {
        '.rapid-git/config': emptyConfig,
      },
    },
    'refusing write .rapid-git/config #2': {},
    'refusing commit .rapid-git/config #4': {},
    'killing after commit .rapid-git/config #4': {},
    'refusing listing .rapid-git/objects/28 #1': {},
    'killing after listing .rapid-git/objects/28 #1': {},
    'refusing listing .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after listing .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {
        git: {
          'object 28ac244026a7b56d1b4a4d3b2d465b0fb74720e3': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing listing .rapid-git/objects/12 #1': {},
    'killing after listing .rapid-git/objects/12 #1': {},
    'refusing listing .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after listing .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {
        git: {
          'object 121ef7d664a865adb3527999a4e03b12d1790597': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing listing .rapid-git/objects/36 #1': {},
    'killing after listing .rapid-git/objects/36 #1': {},
    'refusing listing .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after listing .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {
        git: {
          'object 36ebd48f06d163408ae745dc0b0cdf521fbd71c8': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing listing .rapid-git/objects/d1 #1': {},
    'killing after listing .rapid-git/objects/d1 #1': {},
    'refusing listing .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'killing after listing .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7': emptyObject,
        },
      },
    'refusing write .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7': emptyObject,
        },
      },
    'refusing commit .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {
        git: {
          'object d1aa5e3f7210aeb0207102f97ea7a68f737ec3e7': emptyObject,
        },
      },
    'killing after commit .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'refusing open .rapid-git/refs/heads/main #1': {},
    'refusing truncate .rapid-git/refs/heads/main #1': {},
    'refusing commit .rapid-git/refs/heads/main #1': {},
    'killing after commit .rapid-git/refs/heads/main #1': {
      git: {
        HEAD: emptyBranch,
      },
    },
    'refusing write .rapid-git/refs/heads/main #1': {},
    'refusing commit .rapid-git/refs/heads/main #2': {},
    'killing after commit .rapid-git/refs/heads/main #2': {},
  },
};
