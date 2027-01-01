import { Marks, ScenarioId } from '@rapid-cmi5/storage-contract';

// The losses today's browser storage and picked folder show, by point and by
// the subject each outcome finds wrong with the state it is in, so that every
// other subject of that outcome, and any other state of this one, still has to
// pass. Each loss is named once and used by every point that shows it.
// The list omits Git objects because each run can cut different ones short.

const emptyFile =
  'The new file reopens empty because the save stopped after creation and before publication.';
const editedUnderOldName =
  'The edited slide reopens under its old name, because the save stopped between writing it and moving it.';
const mixedRevisions =
  'The save stopped between files, so the project reopens with some of them from before the save and some from it.';
export const emptyObject =
  'A Git object reopens empty, because Git writes it in place and the save stopped before its bytes.';
export const swapFileLeft =
  'A swap file is left beside a Git object, because the save was killed while the stream it writes the object through was open.';
const emptyNote =
  'The note of what was staged reopens empty, because the save stopped after creating it. An empty note names no file.';
const temporaryLeft =
  'The temporary copy of the image is left beside it, because the rename stopped before removing it.';
const renameWarning =
  'The first opening asks which copy to keep because one file is empty and the other holds the image.';
const emptyTemporaryLeft =
  'An empty temporary copy of the image is left beside it, because the rename stopped after creating it.';
const committedStillNoted =
  'The commit is made and whole, but the note of what was staged still names its files, because renewing the note was refused. The note counts for a file only while the last commit holds what it held at staging.';
const emptyIndexCopyLeft =
  'An empty copy of the index is left beside it, because the commit stopped after creating it. No commit was made, Git does not read the copy, and the next commit from Changes replaces and removes it.';
const indexCopyLeft =
  'The copy of the index is left beside it, because the commit stopped before removing it. Git does not read the copy, and the next commit from Changes replaces and removes it.';
const indexNotReplaced =
  'The commit stopped before the index was replaced, so the copy of the index is left beside it. The save had staged this slide already, so the index holds what the commit holds all the same.';

export const browserMatrix: Record<ScenarioId, Record<string, Marks>> = {
  'slide-edit': {
    'refusing write contract/RC5.yaml #1': {},
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
  },
  'slide-rename': {
    'refusing write contract/RC5.yaml #1': {},
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
  },
  'new-lesson': {
    'refusing listing contract #1': {},
    'killing after listing contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
  },
  'image-paste': {
    'refusing listing contract/intro/Assets/Images #1': {},
    'killing after listing contract/intro/Assets/Images #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
  },
  'case-rename': {
    'refusing listing contract/intro/Assets/Images #1': {},
    'killing after listing contract/intro/Assets/Images #1': {},
  },
  'slide-delete': {
    'refusing write contract/RC5.yaml #1': {},
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
  },
  commit: {
    'refusing write contract/RC5.yaml #1': {},
    'killing after write contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/index #1': {},
    'killing after write .rapid-git/index #1': {},
    'refusing write .rapid-git/config #1': {},
    'killing after write .rapid-git/config #1': {},
    'refusing listing .rapid-git #1': {},
    'killing after listing .rapid-git #1': {},
  },
  'commit-unstaged': {
    'refusing write .rapid-git/config #1': {},
    'killing after write .rapid-git/config #1': {},
    'refusing listing .rapid-git #1': {},
    'killing after listing .rapid-git #1': {},
  },
};

export const pickedMatrix: Record<ScenarioId, Record<string, Marks>> = {
  'slide-edit': {
    'refusing open contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/intro/opening.md #1': {},
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #1': {},
    'killing after commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {},
    'refusing listing .rapid-git/objects/1d #1': {},
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/rapid-staged.json #1': {},
    'killing after listing .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
      untouched: { '.rapid-git/rapid-staged.json is empty': emptyNote },
    },
    'refusing write .rapid-git/rapid-staged.json #1': {},
    'refusing commit .rapid-git/rapid-staged.json #1': {},
    'killing after commit .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
  },
  'slide-rename': {
    'refusing open contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'refusing write contract/intro/opening.md #1': {},
    'refusing delete contract/intro/opening.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'killing after delete contract/intro/opening.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing contract/intro/revised.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'killing after listing contract/intro/revised.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
        'contract/intro/revised.md is empty': emptyFile,
      },
    },
    'refusing write contract/intro/revised.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'refusing commit contract/intro/revised.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'killing after commit contract/intro/revised.md #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/37 #1': {},
    'killing after listing .rapid-git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {},
    'killing after listing .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/1d #1': {},
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {},
    'refusing commit .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {},
    'killing after commit .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/rapid-staged.json #1': {},
    'killing after listing .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
      untouched: { '.rapid-git/rapid-staged.json is empty': emptyNote },
    },
    'refusing write .rapid-git/rapid-staged.json #1': {},
    'refusing commit .rapid-git/rapid-staged.json #1': {},
    'killing after commit .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
  },
  'new-lesson': {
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
        'contract/second/slide-1.md is empty': emptyFile,
      },
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/second/slide-1.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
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
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/bd #1': {},
    'killing after listing .rapid-git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {},
    'killing after listing .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/c1 #1': {},
    'killing after listing .rapid-git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {},
    'refusing commit .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {},
    'killing after commit .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {},
    'killing after listing .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {},
    'refusing commit .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {},
    'killing after commit .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/rapid-staged.json #1': {},
    'killing after listing .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
      untouched: { '.rapid-git/rapid-staged.json is empty': emptyNote },
    },
    'refusing write .rapid-git/rapid-staged.json #1': {},
    'refusing commit .rapid-git/rapid-staged.json #1': {},
    'killing after commit .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
  },
  'image-paste': {
    'refusing listing contract/intro/Assets/Images/photo.png #1': {},
    'killing after listing contract/intro/Assets/Images/photo.png #1': {
      whole: {
        'contract/intro/Assets/Images/photo.png is empty': emptyFile,
      },
    },
    'refusing write contract/intro/Assets/Images/photo.png #1': {},
    'refusing commit contract/intro/Assets/Images/photo.png #1': {},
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
      },
    'refusing write .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {},
    'refusing commit .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {},
    'killing after commit .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/rapid-staged.json #1': {},
    'killing after listing .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
      untouched: { '.rapid-git/rapid-staged.json is empty': emptyNote },
    },
    'refusing write .rapid-git/rapid-staged.json #1': {},
    'refusing commit .rapid-git/rapid-staged.json #1': {},
    'killing after commit .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
  },
  'case-rename': {
    'refusing listing contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
    'killing after listing contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        opens: {
          'the editor showed the dialog "Unfinished rename"': renameWarning,
        },
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is empty':
            emptyTemporaryLeft,
        },
      },
    'refusing write contract/intro/Assets/Images/.diagram.png.renaming #1': {},
    'refusing commit contract/intro/Assets/Images/.diagram.png.renaming #1': {},
    'killing after commit contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
    'refusing delete contract/intro/Assets/Images/diagram.png #1': {},
    'killing after delete contract/intro/Assets/Images/diagram.png #1': {},
    'refusing listing contract/intro/Assets/Images/Diagram.png #1': {},
    'killing after listing contract/intro/Assets/Images/Diagram.png #1': {
      opens: {
        'the editor showed the dialog "Unfinished rename"': renameWarning,
      },
      whole: {
        'contract/intro/Assets/Images/Diagram.png is empty': emptyFile,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'refusing write contract/intro/Assets/Images/Diagram.png #1': {},
    'refusing commit contract/intro/Assets/Images/Diagram.png #1': {},
    'killing after commit contract/intro/Assets/Images/Diagram.png #1': {},
    'refusing delete contract/intro/Assets/Images/.diagram.png.renaming #1': {},
    'killing after delete contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
  },
  'slide-delete': {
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
    'refusing commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/24 #1': {},
    'killing after listing .rapid-git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {},
    'killing after listing .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {},
    'refusing commit .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {},
    'killing after commit .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/rapid-staged.json #1': {},
    'killing after listing .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
      untouched: { '.rapid-git/rapid-staged.json is empty': emptyNote },
    },
    'refusing write .rapid-git/rapid-staged.json #1': {},
    'refusing commit .rapid-git/rapid-staged.json #1': {},
    'killing after commit .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
  },
  commit: {
    'refusing open contract/intro/opening.md #1': {},
    'refusing commit contract/intro/opening.md #1': {},
    'killing after commit contract/intro/opening.md #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/intro/opening.md #1': {},
    'refusing open contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing commit contract/RC5.yaml #1': {},
    'killing after commit contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/RC5.yaml #1': {},
    'refusing listing .rapid-git/objects/1d #1': {},
    'killing after listing .rapid-git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing listing .rapid-git/rapid-staged.json #1': {},
    'killing after listing .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
      untouched: { '.rapid-git/rapid-staged.json is empty': emptyNote },
    },
    'refusing write .rapid-git/rapid-staged.json #1': {},
    'refusing commit .rapid-git/rapid-staged.json #1': {},
    'killing after commit .rapid-git/rapid-staged.json #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing open .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
    'refusing open .rapid-git/config #1': {},
    'refusing commit .rapid-git/config #1': {},
    'killing after commit .rapid-git/config #1': {},
    'refusing write .rapid-git/config #1': {},
    'refusing commit .rapid-git/config #2': {},
    'killing after commit .rapid-git/config #2': {},
    'refusing write .rapid-git/config #2': {},
    'refusing listing .rapid-git/objects/28 #1': {},
    'killing after listing .rapid-git/objects/28 #1': {},
    'refusing listing .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after listing .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing write .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing commit .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after commit .rapid-git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing listing .rapid-git/objects/12 #1': {},
    'killing after listing .rapid-git/objects/12 #1': {},
    'refusing listing .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after listing .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing write .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing commit .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after commit .rapid-git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing listing .rapid-git/objects/36 #1': {},
    'killing after listing .rapid-git/objects/36 #1': {},
    'refusing listing .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after listing .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing write .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing commit .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after commit .rapid-git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing listing .rapid-git/objects/b1 #1': {},
    'killing after listing .rapid-git/objects/b1 #1': {},
    'refusing listing .rapid-git/objects/b1/d0ad2ea7b624091ef2dc8553e5aac330228069 #1':
      {},
    'killing after listing .rapid-git/objects/b1/d0ad2ea7b624091ef2dc8553e5aac330228069 #1':
      {},
    'refusing write .rapid-git/objects/b1/d0ad2ea7b624091ef2dc8553e5aac330228069 #1':
      {},
    'refusing commit .rapid-git/objects/b1/d0ad2ea7b624091ef2dc8553e5aac330228069 #1':
      {},
    'killing after commit .rapid-git/objects/b1/d0ad2ea7b624091ef2dc8553e5aac330228069 #1':
      {},
    'refusing listing .rapid-git/index.next #1': {},
    'killing after listing .rapid-git/index.next #1': {
      untouched: { '.rapid-git/index.next is empty': emptyIndexCopyLeft },
    },
    'refusing write .rapid-git/index.next #1': {},
    'refusing commit .rapid-git/index.next #1': {},
    'killing after commit .rapid-git/index.next #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'refusing open .rapid-git/refs/heads/main #1': {},
    'refusing commit .rapid-git/refs/heads/main #1': {},
    'killing after commit .rapid-git/refs/heads/main #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexNotReplaced,
      },
    },
    'refusing write .rapid-git/refs/heads/main #1': {},
    'refusing write .rapid-git/index #2': {},
    'refusing commit .rapid-git/index #2': {},
    'killing after commit .rapid-git/index #2': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'refusing delete .rapid-git/index.next #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
      receipt: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'killing after delete .rapid-git/index.next #1': {},
    'refusing commit .rapid-git/rapid-staged.json #2': {
      receipt: {
        '.rapid-git/rapid-staged.json is at ce4feb6': committedStillNoted,
      },
    },
    'killing after commit .rapid-git/rapid-staged.json #2': {},
    'refusing write .rapid-git/rapid-staged.json #2': {
      receipt: {
        '.rapid-git/rapid-staged.json is at ce4feb6': committedStillNoted,
      },
    },
  },
  'commit-unstaged': {
    'refusing open .rapid-git/config #1': {},
    'refusing write .rapid-git/config #1': {},
    'refusing commit .rapid-git/config #1': {},
    'killing after commit .rapid-git/config #1': {},
    'refusing write .rapid-git/config #2': {},
    'refusing commit .rapid-git/config #2': {},
    'killing after commit .rapid-git/config #2': {},
    'refusing listing .rapid-git/objects/1d #1': {},
    'killing after listing .rapid-git/objects/1d #1': {},
    'refusing listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after listing .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing listing .rapid-git/objects/17 #1': {},
    'killing after listing .rapid-git/objects/17 #1': {},
    'refusing write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing listing .rapid-git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'killing after listing .rapid-git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'refusing write .rapid-git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'refusing commit .rapid-git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'killing after commit .rapid-git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'refusing listing .rapid-git/objects/f5 #1': {},
    'killing after listing .rapid-git/objects/f5 #1': {},
    'refusing listing .rapid-git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'killing after listing .rapid-git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'refusing write .rapid-git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'refusing commit .rapid-git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'killing after commit .rapid-git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'refusing listing .rapid-git/objects/38 #1': {},
    'killing after listing .rapid-git/objects/38 #1': {},
    'refusing listing .rapid-git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'killing after listing .rapid-git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'refusing write .rapid-git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'refusing commit .rapid-git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'killing after commit .rapid-git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'refusing listing .rapid-git/objects/0b #1': {},
    'killing after listing .rapid-git/objects/0b #1': {},
    'refusing listing .rapid-git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'killing after listing .rapid-git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'refusing write .rapid-git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'refusing commit .rapid-git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'killing after commit .rapid-git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'refusing listing .rapid-git/objects/1e #1': {},
    'killing after listing .rapid-git/objects/1e #1': {},
    'refusing listing .rapid-git/objects/1e/588bfedda967a43c97c51c90660b14dfe075d5 #1':
      {},
    'killing after listing .rapid-git/objects/1e/588bfedda967a43c97c51c90660b14dfe075d5 #1':
      {},
    'refusing write .rapid-git/objects/1e/588bfedda967a43c97c51c90660b14dfe075d5 #1':
      {},
    'refusing commit .rapid-git/objects/1e/588bfedda967a43c97c51c90660b14dfe075d5 #1':
      {},
    'killing after commit .rapid-git/objects/1e/588bfedda967a43c97c51c90660b14dfe075d5 #1':
      {},
    'refusing listing .rapid-git/index.next #1': {},
    'killing after listing .rapid-git/index.next #1': {
      untouched: { '.rapid-git/index.next is empty': emptyIndexCopyLeft },
    },
    'refusing write .rapid-git/index.next #1': {},
    'refusing commit .rapid-git/index.next #1': {},
    'killing after commit .rapid-git/index.next #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'refusing listing .rapid-git/rapid-commit.json #1': {},
    'killing after listing .rapid-git/rapid-commit.json #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'refusing write .rapid-git/rapid-commit.json #1': {},
    'refusing commit .rapid-git/rapid-commit.json #1': {},
    'killing after commit .rapid-git/rapid-commit.json #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'refusing open .rapid-git/refs/heads/main #1': {},
    'refusing write .rapid-git/refs/heads/main #1': {},
    'refusing commit .rapid-git/refs/heads/main #1': {},
    'killing after commit .rapid-git/refs/heads/main #1': {},
    'refusing open .rapid-git/index #1': {},
    'refusing write .rapid-git/index #1': {},
    'refusing commit .rapid-git/index #1': {},
    'killing after commit .rapid-git/index #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'refusing delete .rapid-git/index.next #1': {
      untouched: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
      receipt: {
        '.rapid-git/index.next holds the index of the save': indexCopyLeft,
      },
    },
    'killing after delete .rapid-git/index.next #1': {},
    'refusing delete .rapid-git/rapid-commit.json #1': {},
    'killing after delete .rapid-git/rapid-commit.json #1': {},
  },
};
