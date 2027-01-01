import { Marks, ScenarioId } from '@rapid-cmi5/storage-contract';

// The losses today's handler shows, by point and by the subject each outcome
// finds wrong with the state it is in, so that every other subject of that
// outcome, and any other state of this one, still has to pass.
// Each loss is named once and used by every point that shows it.

const editedUnderOldName =
  'The edited slide reopens under its old name, because the save stopped between writing it and moving it.';
const mixedRevisions =
  'The save stopped between files, so the project reopens with some of them from before the save and some from it.';
const temporaryOnly =
  'The image reopens only under its temporary name, because the rename stopped after removing the old name.';
const temporaryLeft =
  'The temporary copy of the image is left beside it, because the rename stopped before removing it.';
const committedStillNoted =
  'The commit is made and whole, but the note of what was staged still names its files, because renewing the note was refused. The note counts for a file only while the last commit holds what it held at staging.';
const indexLocked =
  'The commit is made, but the app was killed before it replaced the index, and the lock of the index stays. The app never removes a lock that it finds, so it refuses to stage and to commit until the lock is gone, and then finishes the index first.';
const commitStillNoted =
  'The note that names the index to replace is kept until the lock of the index is gone, because the app finishes the commit from it.';

export const desktopMatrix: Record<ScenarioId, Record<string, Marks>> = {
  'slide-edit': {
    'refusing truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'killing after rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract/intro #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/intro #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/1d #1': {},
    'killing after listing .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/1d #1': {},
    'killing after sync .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git #1': {},
    'killing after sync .git #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing delete .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
  },
  'slide-rename': {
    'refusing truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'killing after rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {
        whole: {
          'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
        },
      },
    'refusing sync contract/intro #1': {
      whole: {
        'contract/intro/opening.md is at 1d86fba': editedUnderOldName,
      },
    },
    'killing after sync contract/intro #1': {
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
    'refusing truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/37 #1': {},
    'killing after listing .git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/1d #1': {},
    'killing after listing .git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* #1':
      {},
    'killing after truncate .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* #1':
      {},
    'killing after write .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* #1':
      {},
    'killing after sync .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* to .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {},
    'killing after rename .git/objects/37/.rc5-tmp-4fe9c53f880c75b7ca03cec3c4727ee9c6efca-* to .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/37 #1': {},
    'killing after sync .git/objects/37 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/objects/1d #1': {},
    'killing after sync .git/objects/1d #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git #1': {},
    'killing after sync .git #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing delete .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/opening.md from the save, contract/intro/revised.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
  },
  'new-lesson': {
    'refusing truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'killing after rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'refusing sync contract/intro #1': {},
    'killing after sync contract/intro #1': {},
    'refusing listing contract/second #1': {},
    'killing after listing contract/second #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link contract/second/.rc5-tmp-slide-1.md-* to contract/second/slide-1.md #1':
      {
        'one revision': {
          'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from before the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after link contract/second/.rc5-tmp-slide-1.md-* to contract/second/slide-1.md #1':
      {
        'one revision': {
          'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing delete contract/second/.rc5-tmp-slide-1.md-* #1': {},
    'killing after delete contract/second/.rc5-tmp-slide-1.md-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/second #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/second #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/bd #1': {},
    'killing after listing .git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/c1 #1': {},
    'killing after listing .git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* #1':
      {},
    'killing after truncate .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* #1':
      {},
    'killing after write .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing truncate .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* #1':
      {},
    'killing after truncate .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* #1':
      {},
    'killing after write .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* #1':
      {},
    'killing after sync .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* to .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {},
    'killing after rename .git/objects/bd/.rc5-tmp-838ad4cac23a1232ff9f75b3f161ea3c40e533-* to .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* #1':
      {},
    'killing after sync .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* to .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {},
    'killing after rename .git/objects/c1/.rc5-tmp-2071833910e3c7535ad380e5e7141d7f4aeef8-* to .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/bd #1': {},
    'killing after sync .git/objects/bd #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/objects/c1 #1': {},
    'killing after sync .git/objects/c1 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git #1': {},
    'killing after sync .git #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing delete .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/second from the save, contract/second/slide-1.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
  },
  'image-paste': {
    'refusing truncate contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1':
      {},
    'killing after truncate contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1':
      {},
    'refusing write contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1': {},
    'killing after write contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1':
      {},
    'refusing sync contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1': {},
    'killing after sync contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1':
      {},
    'refusing link contract/intro/Assets/Images/.rc5-tmp-photo.png-* to contract/intro/Assets/Images/photo.png #1':
      {},
    'killing after link contract/intro/Assets/Images/.rc5-tmp-photo.png-* to contract/intro/Assets/Images/photo.png #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing delete contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1': {},
    'killing after delete contract/intro/Assets/Images/.rc5-tmp-photo.png-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract/intro/Assets/Images #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/intro/Assets/Images #1': {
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
    'refusing truncate .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after truncate .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after write .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after sync .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* to .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'killing after rename .git/objects/56/.rc5-tmp-83d6e129f74d8317f2bee302bbdb9ee69940f9-* to .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9 #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/56 #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync .git/objects/56 #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git #1': {},
    'killing after sync .git #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing delete .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/Assets/Images/photo.png from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
  },
  'case-rename': {
    'refusing truncate contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'killing after truncate contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'refusing write contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'killing after write contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'refusing sync contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'killing after sync contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'refusing link contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* to contract/intro/Assets/Images/.diagram.png.renaming #1':
      {},
    'killing after link contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* to contract/intro/Assets/Images/.diagram.png.renaming #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing delete contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {},
    'killing after delete contract/intro/Assets/Images/.rc5-tmp-.diagram.png.renaming-* #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing sync contract/intro/Assets/Images #1': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after sync contract/intro/Assets/Images #1': {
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
    'refusing truncate contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
            temporaryOnly,
        },
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'killing after truncate contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
            temporaryOnly,
        },
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing write contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after write contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
            temporaryOnly,
        },
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing sync contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1': {
      'one revision': {
        'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
          temporaryOnly,
      },
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after sync contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
            temporaryOnly,
        },
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing link contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* to contract/intro/Assets/Images/Diagram.png #1':
      {
        'one revision': {
          'contract/intro/Assets/Images/Diagram.png from before the save, contract/intro/Assets/Images/diagram.png from the save':
            temporaryOnly,
        },
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'killing after link contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* to contract/intro/Assets/Images/Diagram.png #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing delete contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1':
      {},
    'killing after delete contract/intro/Assets/Images/.rc5-tmp-Diagram.png-* #1':
      {
        untouched: {
          'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
            temporaryLeft,
        },
      },
    'refusing sync contract/intro/Assets/Images #2': {
      untouched: {
        'contract/intro/Assets/Images/.diagram.png.renaming is at 6bc569f':
          temporaryLeft,
      },
    },
    'killing after sync contract/intro/Assets/Images #2': {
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
    'refusing truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'killing after rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'refusing sync contract/intro #1': {},
    'killing after sync contract/intro #1': {},
    'refusing delete contract/intro/closing.md #1': {},
    'killing after delete contract/intro/closing.md #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1': {
      'one revision': {
        'contract/RC5.yaml from before the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/24 #1': {},
    'killing after listing .git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* #1':
      {},
    'killing after truncate .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* #1':
      {},
    'killing after write .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* #1':
      {},
    'killing after sync .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* to .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {},
    'killing after rename .git/objects/24/.rc5-tmp-79cf59d8f28bdaaa66b416735dc02d30cbe0b2-* to .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2 #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/24 #1': {},
    'killing after sync .git/objects/24 #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        'one revision': {
          'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git #1': {},
    'killing after sync .git #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing delete .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/RC5.yaml from the save, contract/intro/closing.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
  },
  commit: {
    'refusing truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after truncate contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after write contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'killing after sync contract/intro/.rc5-tmp-opening.md-* #1': {},
    'refusing rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {},
    'killing after rename contract/intro/.rc5-tmp-opening.md-* to contract/intro/opening.md #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract/intro #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/intro #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after truncate contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after write contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract/.rc5-tmp-RC5.yaml-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after rename contract/.rc5-tmp-RC5.yaml-* to contract/RC5.yaml #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync contract #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'killing after sync contract #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing listing .git/objects/1d #1': {},
    'killing after listing .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git/objects/1d #1': {},
    'killing after sync .git/objects/1d #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        'one revision': {
          'contract/intro/opening.md from the save, the index from before the save':
            mixedRevisions,
        },
      },
    'refusing sync .git #1': {},
    'killing after sync .git #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing delete .git/.rc5-tmp-rapid-staged.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-staged.json-* #1': {
      'one revision': {
        'contract/intro/opening.md from the save, the index from before the save':
          mixedRevisions,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
    'refusing truncate .git/.rc5-tmp-config-* #1': {},
    'killing after truncate .git/.rc5-tmp-config-* #1': {},
    'refusing write .git/.rc5-tmp-config-* #1': {},
    'killing after write .git/.rc5-tmp-config-* #1': {},
    'refusing sync .git/.rc5-tmp-config-* #1': {},
    'killing after sync .git/.rc5-tmp-config-* #1': {},
    'refusing rename .git/.rc5-tmp-config-* to .git/config #1': {},
    'killing after rename .git/.rc5-tmp-config-* to .git/config #1': {},
    'refusing sync .git #3': {},
    'killing after sync .git #3': {},
    'refusing truncate .git/.rc5-tmp-config-* #2': {},
    'killing after truncate .git/.rc5-tmp-config-* #2': {},
    'refusing write .git/.rc5-tmp-config-* #2': {},
    'killing after write .git/.rc5-tmp-config-* #2': {},
    'refusing sync .git/.rc5-tmp-config-* #2': {},
    'killing after sync .git/.rc5-tmp-config-* #2': {},
    'refusing rename .git/.rc5-tmp-config-* to .git/config #2': {},
    'killing after rename .git/.rc5-tmp-config-* to .git/config #2': {},
    'refusing sync .git #4': {},
    'killing after sync .git #4': {},
    'refusing listing .git/objects/28 #1': {},
    'killing after listing .git/objects/28 #1': {},
    'refusing truncate .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* #1':
      {},
    'killing after truncate .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* #1':
      {},
    'refusing write .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* #1':
      {},
    'killing after write .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* #1':
      {},
    'refusing sync .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* #1':
      {},
    'killing after sync .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* #1':
      {},
    'refusing rename .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* to .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'killing after rename .git/objects/28/.rc5-tmp-ac244026a7b56d1b4a4d3b2d465b0fb74720e3-* to .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3 #1':
      {},
    'refusing sync .git/objects/28 #1': {},
    'killing after sync .git/objects/28 #1': {},
    'refusing listing .git/objects/12 #1': {},
    'killing after listing .git/objects/12 #1': {},
    'refusing truncate .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* #1':
      {},
    'killing after truncate .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* #1':
      {},
    'refusing write .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* #1':
      {},
    'killing after write .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* #1':
      {},
    'refusing sync .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* #1':
      {},
    'killing after sync .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* #1':
      {},
    'refusing rename .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* to .git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'killing after rename .git/objects/12/.rc5-tmp-1ef7d664a865adb3527999a4e03b12d1790597-* to .git/objects/12/1ef7d664a865adb3527999a4e03b12d1790597 #1':
      {},
    'refusing sync .git/objects/12 #1': {},
    'killing after sync .git/objects/12 #1': {},
    'refusing listing .git/objects/36 #1': {},
    'killing after listing .git/objects/36 #1': {},
    'refusing truncate .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* #1':
      {},
    'killing after truncate .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* #1':
      {},
    'refusing write .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* #1':
      {},
    'killing after write .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* #1':
      {},
    'refusing sync .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* #1':
      {},
    'killing after sync .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* #1':
      {},
    'refusing rename .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* to .git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'killing after rename .git/objects/36/.rc5-tmp-ebd48f06d163408ae745dc0b0cdf521fbd71c8-* to .git/objects/36/ebd48f06d163408ae745dc0b0cdf521fbd71c8 #1':
      {},
    'refusing sync .git/objects/36 #1': {},
    'killing after sync .git/objects/36 #1': {},
    'refusing listing .git/objects/d1 #1': {},
    'killing after listing .git/objects/d1 #1': {},
    'refusing truncate .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* #1':
      {},
    'killing after truncate .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* #1':
      {},
    'refusing write .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* #1':
      {},
    'killing after write .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* #1':
      {},
    'refusing sync .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* #1':
      {},
    'killing after sync .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* #1':
      {},
    'refusing rename .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* to .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'killing after rename .git/objects/d1/.rc5-tmp-aa5e3f7210aeb0207102f97ea7a68f737ec3e7-* to .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7 #1':
      {},
    'refusing sync .git/objects/d1 #1': {},
    'killing after sync .git/objects/d1 #1': {},
    'refusing truncate .git/HEAD.lock #1': {},
    'killing after truncate .git/HEAD.lock #1': {},
    'refusing truncate .git/refs/heads/main.lock #1': {},
    'killing after truncate .git/refs/heads/main.lock #1': {},
    'refusing write .git/refs/heads/main.lock #1': {},
    'killing after write .git/refs/heads/main.lock #1': {},
    'refusing sync .git/refs/heads/main.lock #1': {},
    'killing after sync .git/refs/heads/main.lock #1': {},
    'refusing rename .git/refs/heads/main.lock to .git/refs/heads/main #1': {},
    'killing after rename .git/refs/heads/main.lock to .git/refs/heads/main #1':
      {},
    'refusing sync .git/refs/heads #1': {},
    'killing after sync .git/refs/heads #1': {},
    'refusing delete .git/HEAD.lock #1': {},
    'killing after delete .git/HEAD.lock #1': {},
    'refusing truncate .git/.rc5-tmp-rapid-staged.json-* #2': {
      receipt: { '.git/rapid-staged.json is at ce4feb6': committedStillNoted },
    },
    'killing after truncate .git/.rc5-tmp-rapid-staged.json-* #2': {},
    'refusing write .git/.rc5-tmp-rapid-staged.json-* #2': {
      receipt: { '.git/rapid-staged.json is at ce4feb6': committedStillNoted },
    },
    'killing after write .git/.rc5-tmp-rapid-staged.json-* #2': {},
    'refusing sync .git/.rc5-tmp-rapid-staged.json-* #2': {
      receipt: { '.git/rapid-staged.json is at ce4feb6': committedStillNoted },
    },
    'killing after sync .git/.rc5-tmp-rapid-staged.json-* #2': {},
    'refusing rename .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {
        receipt: {
          '.git/rapid-staged.json is at ce4feb6': committedStillNoted,
        },
      },
    'killing after rename .git/.rc5-tmp-rapid-staged.json-* to .git/rapid-staged.json #1':
      {},
    'refusing sync .git #5': {},
    'killing after sync .git #5': {},
  },
  'commit-unstaged': {
    'refusing truncate .git/.rc5-tmp-config-* #1': {},
    'killing after truncate .git/.rc5-tmp-config-* #1': {},
    'refusing write .git/.rc5-tmp-config-* #1': {},
    'killing after write .git/.rc5-tmp-config-* #1': {},
    'refusing sync .git/.rc5-tmp-config-* #1': {},
    'killing after sync .git/.rc5-tmp-config-* #1': {},
    'refusing rename .git/.rc5-tmp-config-* to .git/config #1': {},
    'killing after rename .git/.rc5-tmp-config-* to .git/config #1': {},
    'refusing sync .git #1': {},
    'killing after sync .git #1': {},
    'refusing truncate .git/.rc5-tmp-config-* #2': {},
    'killing after truncate .git/.rc5-tmp-config-* #2': {},
    'refusing write .git/.rc5-tmp-config-* #2': {},
    'killing after write .git/.rc5-tmp-config-* #2': {},
    'refusing sync .git/.rc5-tmp-config-* #2': {},
    'killing after sync .git/.rc5-tmp-config-* #2': {},
    'refusing rename .git/.rc5-tmp-config-* to .git/config #2': {},
    'killing after rename .git/.rc5-tmp-config-* to .git/config #2': {},
    'refusing sync .git #2': {},
    'killing after sync .git #2': {},
    'refusing listing .git/objects/1d #1': {},
    'killing after listing .git/objects/1d #1': {},
    'refusing listing .git/objects/17 #1': {},
    'killing after listing .git/objects/17 #1': {},
    'refusing truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after truncate .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'refusing write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after write .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'refusing truncate .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* #1':
      {},
    'killing after truncate .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* #1':
      {},
    'refusing sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'killing after sync .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* #1':
      {},
    'refusing write .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* #1':
      {},
    'killing after write .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* #1':
      {},
    'refusing sync .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* #1':
      {},
    'killing after sync .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* #1':
      {},
    'refusing rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after rename .git/objects/1d/.rc5-tmp-86fba4bcc292f60de21df4bd90148fa137def5-* to .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'refusing sync .git/objects/1d #1': {},
    'killing after sync .git/objects/1d #1': {},
    'refusing rename .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* to .git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'killing after rename .git/objects/17/.rc5-tmp-e0f0dedfdc83c924c6399a21434fc8240f488c-* to .git/objects/17/e0f0dedfdc83c924c6399a21434fc8240f488c #1':
      {},
    'refusing sync .git/objects/17 #1': {},
    'killing after sync .git/objects/17 #1': {},
    'refusing listing .git/objects/f5 #1': {},
    'killing after listing .git/objects/f5 #1': {},
    'refusing truncate .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* #1':
      {},
    'killing after truncate .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* #1':
      {},
    'refusing write .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* #1':
      {},
    'killing after write .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* #1':
      {},
    'refusing sync .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* #1':
      {},
    'killing after sync .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* #1':
      {},
    'refusing rename .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* to .git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'killing after rename .git/objects/f5/.rc5-tmp-918e79c733327281f055e2cb0fda93bf9723a6-* to .git/objects/f5/918e79c733327281f055e2cb0fda93bf9723a6 #1':
      {},
    'refusing sync .git/objects/f5 #1': {},
    'killing after sync .git/objects/f5 #1': {},
    'refusing listing .git/objects/38 #1': {},
    'killing after listing .git/objects/38 #1': {},
    'refusing truncate .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* #1':
      {},
    'killing after truncate .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* #1':
      {},
    'refusing write .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* #1':
      {},
    'killing after write .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* #1':
      {},
    'refusing sync .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* #1':
      {},
    'killing after sync .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* #1':
      {},
    'refusing rename .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* to .git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'killing after rename .git/objects/38/.rc5-tmp-1a1af5bb297113993bf0678a6330bebd3be2ec-* to .git/objects/38/1a1af5bb297113993bf0678a6330bebd3be2ec #1':
      {},
    'refusing sync .git/objects/38 #1': {},
    'killing after sync .git/objects/38 #1': {},
    'refusing listing .git/objects/0b #1': {},
    'killing after listing .git/objects/0b #1': {},
    'refusing truncate .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* #1':
      {},
    'killing after truncate .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* #1':
      {},
    'refusing write .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* #1':
      {},
    'killing after write .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* #1':
      {},
    'refusing sync .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* #1':
      {},
    'killing after sync .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* #1':
      {},
    'refusing rename .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* to .git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'killing after rename .git/objects/0b/.rc5-tmp-a4e1cdfda47e7c8efe7c437c6f27868f442756-* to .git/objects/0b/a4e1cdfda47e7c8efe7c437c6f27868f442756 #1':
      {},
    'refusing sync .git/objects/0b #1': {},
    'killing after sync .git/objects/0b #1': {},
    'refusing listing .git/objects/be #1': {},
    'killing after listing .git/objects/be #1': {},
    'refusing truncate .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* #1':
      {},
    'killing after truncate .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* #1':
      {},
    'refusing write .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* #1':
      {},
    'killing after write .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* #1':
      {},
    'refusing sync .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* #1':
      {},
    'killing after sync .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* #1':
      {},
    'refusing rename .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* to .git/objects/be/752f432110ec7b45bf76aa7a51991b456cf966 #1':
      {},
    'killing after rename .git/objects/be/.rc5-tmp-752f432110ec7b45bf76aa7a51991b456cf966-* to .git/objects/be/752f432110ec7b45bf76aa7a51991b456cf966 #1':
      {},
    'refusing sync .git/objects/be #1': {},
    'killing after sync .git/objects/be #1': {},
    'refusing truncate .git/index.lock #1': {},
    'killing after truncate .git/index.lock #1': {},
    'refusing write .git/index.lock #1': {},
    'killing after write .git/index.lock #1': {},
    'refusing sync .git/index.lock #1': {},
    'killing after sync .git/index.lock #1': {},
    'refusing truncate .git/HEAD.lock #1': {},
    'killing after truncate .git/HEAD.lock #1': {},
    'refusing truncate .git/refs/heads/main.lock #1': {},
    'killing after truncate .git/refs/heads/main.lock #1': {},
    'refusing truncate .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'killing after truncate .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'refusing write .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'killing after write .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'refusing sync .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'killing after sync .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'refusing link .git/.rc5-tmp-rapid-commit.json-* to .git/rapid-commit.json #1':
      {},
    'killing after link .git/.rc5-tmp-rapid-commit.json-* to .git/rapid-commit.json #1':
      {},
    'refusing delete .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'killing after delete .git/.rc5-tmp-rapid-commit.json-* #1': {},
    'refusing sync .git #3': {},
    'killing after sync .git #3': {},
    'refusing write .git/refs/heads/main.lock #1': {},
    'killing after write .git/refs/heads/main.lock #1': {},
    'refusing sync .git/refs/heads/main.lock #1': {},
    'killing after sync .git/refs/heads/main.lock #1': {},
    'refusing rename .git/refs/heads/main.lock to .git/refs/heads/main #1': {},
    'killing after rename .git/refs/heads/main.lock to .git/refs/heads/main #1':
      {
        'one revision': {
          'the index from before the save, HEAD from the save': indexLocked,
        },
        untouched: {
          '.git/rapid-commit.json names the index that is behind':
            commitStillNoted,
        },
      },
    'refusing sync .git/refs/heads #1': {},
    'killing after sync .git/refs/heads #1': {
      'one revision': {
        'the index from before the save, HEAD from the save': indexLocked,
      },
      untouched: {
        '.git/rapid-commit.json names the index that is behind':
          commitStillNoted,
      },
    },
    'refusing delete .git/HEAD.lock #1': {},
    'killing after delete .git/HEAD.lock #1': {
      'one revision': {
        'the index from before the save, HEAD from the save': indexLocked,
      },
      untouched: {
        '.git/rapid-commit.json names the index that is behind':
          commitStillNoted,
      },
    },
    'refusing rename .git/index.lock to .git/index #1': {},
    'killing after rename .git/index.lock to .git/index #1': {},
    'refusing sync .git #4': {},
    'killing after sync .git #4': {},
    'refusing delete .git/rapid-commit.json #1': {},
    'killing after delete .git/rapid-commit.json #1': {},
  },
};
