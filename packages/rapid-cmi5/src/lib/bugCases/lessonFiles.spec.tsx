import { configureStore } from '@reduxjs/toolkit';
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';
import { PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { InsertQuotes } from '../design-tools/rapidcmi5_mdx/toolbar/components/InsertQuotes';
import { AuthorError } from '../services/course/authorError';
import { lessonOutsideCourseMessage } from '../services/course/messages';
import {
  ImportStore,
  importStores,
} from '../services/storage/test/importStores';
import {
  type AssetType,
  CurrentLessonAssetsContextProvider,
  useLessonAssets,
} from '../state/course/LessonAssetsContext';
import { useAssetUploadHandlers } from '../state/course/useUploadFile';
import courseBuilder, {
  updateAuPath,
} from '../state/store/courseBuilderReducer';
import repoManager, {
  selectCourse,
  setCurrentRepo,
} from '../state/store/repoManagerReducer';

// The package's test setup replaces the storage libraries with stand-ins, so
// this spec loads the real ones through Node, outside Jest's module registry.
jest.mock('@zenfs/core', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/core',
  ),
);
jest.mock('@zenfs/dom', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/dom',
  ),
);

let mockProject: ImportStore;
jest.mock('../services/storage/gitFsInstance', () => ({
  getFsInstance: () => mockProject.fsInstance,
}));
const mockStageFile = jest.fn();
jest.mock('../state/session/GitContext', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return {
    GitContext: createContext({
      handleStageFile: async (path: string) => mockStageFile(path),
      readFileStatus: async () => 'added',
    }),
  };
});

// The editor has no page to draw on here. Its focus shows an insertion.
const mockFocus = jest.fn();
jest.mock('@mdxeditor/gurx', () => ({
  Cell: () => ({}),
  Signal: () => ({}),
  Action: () => ({}),
  useCellValue: () => ({ update: jest.fn(), focus: mockFocus }),
  useCellValues: () => [[]],
}));
const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual<typeof import('@rapid-cmi5/ui')>('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
  QuotesSettings: (props: {
    handleSubmit: (preset: { id: string }, avatar: string) => Promise<void>;
  }) => (
    <button onClick={() => props.handleSubmit({ id: '1' }, '')}>Apply</button>
  ),
}));
jest.mock(
  '../design-tools/rapidcmi5_mdx/toolbar/components/MUIButtonWithTooltip',
  () => ({
    MUIButtonWithTooltip: (props: { onClick: () => void }) => (
      <button onClick={props.onClick}>Quotes</button>
    ),
  }),
);

const picture = Uint8Array.from([137, 80, 78, 71, 0, 255]);
const pictureText = Buffer.from(picture).toString('latin1');

/** Opens the course "alpha" at a lesson and gives what the editor is drawn in. */
function lessonPage(lessonPath: string) {
  const store = configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  store.dispatch(setCurrentRepo(mockProject.r));
  store.dispatch(selectCourse({ basePath: 'alpha' }));
  store.dispatch(updateAuPath(lessonPath));
  return ({ children }: PropsWithChildren) => (
    <Provider store={store}>
      <CurrentLessonAssetsContextProvider>
        {children}
      </CurrentLessonAssetsContextProvider>
    </Provider>
  );
}

/** Opens a lesson and gives the upload of the editor. */
function openLesson(lessonPath: string) {
  const wrapper = lessonPage(lessonPath);
  return renderHook(useLessonAssets, { wrapper }).result.current.uploadAsset;
}

/** Adds a picture as the picture dialog, a paste and a drop do. */
async function addPicture(lessonPath: string) {
  const wrapper = lessonPage(lessonPath);
  const { result } = renderHook(useAssetUploadHandlers, { wrapper });
  return result.current.image(new File([picture], 'photo.png'));
}

/** Applies the settings of a new quote that has no picture of its own. */
async function addQuote(lessonPath: string) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    headers: new Map([['content-type', 'image/png']]),
    arrayBuffer: async () => picture.slice().buffer,
  });
  const page = render(<InsertQuotes />, { wrapper: lessonPage(lessonPath) });
  fireEvent.click(page.getByText('Quotes'));
  fireEvent.click(page.getByText('Apply'));
  await act(() =>
    waitFor(() =>
      expect(
        mockFocus.mock.calls.length + mockToast.mock.calls.length,
      ).toBeGreaterThan(0),
    ),
  );
  return { settingsAreOpen: page.queryByText('Apply') !== null };
}

const messages = () => mockToast.mock.calls.map(([{ message }]) => message);
const originalFetch = global.fetch;

describe.each(Object.entries(importStores))('in %s', (_name, open) => {
  beforeEach(async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.clearAllMocks();
    mockProject = await open();
    for (const path of [
      'library/alpha/intro/start.md',
      'library/beta/intro/start.md',
      'other/notes.txt',
    ]) {
      await mockProject.put(path, 'text');
    }
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    await mockProject.close();
  });

  it.each<[AssetType, string, string]>([
    ['image', 'alpha/intro', 'Assets/Images'],
    ['video', 'alpha/intro', 'Assets/Videos'],
    ['audio', 'alpha/intro', 'Assets/Audio'],
    ['file', 'alpha/intro', 'Assets/Downloads'],
    // This lesson has no folder yet.
    ['image', 'alpha/new-lesson', 'Assets/Images'],
  ])('adds a file of type %s to %s', async (type, lesson, folder) => {
    const before = Object.keys(await mockProject.all());
    const upload = openLesson(lesson);

    await expect(upload(type, 'sample.bin', picture)).resolves.toBe(
      `./${folder}/sample.bin`,
    );

    const added = Object.entries(await mockProject.all()).filter(
      ([path]) => !before.includes(path) && !path.endsWith('/'),
    );
    expect(added).toEqual([
      [`/library/${lesson}/${folder}/sample.bin`, pictureText],
    ]);
    expect(mockStageFile.mock.calls).toEqual([
      [`${lesson}/${folder}/sample.bin`],
    ]);
  });

  it('adds a picked picture', async () => {
    await expect(addPicture('alpha/intro')).resolves.toBe(
      './Assets/Images/photo.png',
    );
    expect(await mockProject.all()).toHaveProperty(
      ['/library/alpha/intro/Assets/Images/photo.png'],
      pictureText,
    );
    expect(messages()).toEqual([]);
  });

  it('adds the default picture of a quote and inserts the quote', async () => {
    expect(await addQuote('alpha/intro')).toEqual({ settingsAreOpen: false });
    expect(await mockProject.all()).toHaveProperty(
      ['/library/alpha/intro/Assets/Images/quoteAuthorPlaceholder.png'],
      pictureText,
    );
    expect(mockFocus).toHaveBeenCalledTimes(1);
    expect(messages()).toEqual([]);
  });

  const otherLessons = [
    ['beta/intro'],
    ['alpha/../beta/intro'],
    ['../other/intro'],
  ];

  it.each(otherLessons)(
    'gives the reason when a picked picture is not added, case %#',
    async (lesson) => {
      const before = await mockProject.all();
      await expect(addPicture(lesson)).resolves.toBe('');
      expect(messages()).toEqual([
        `Failed to upload photo.png. ${lessonOutsideCourseMessage(lesson)}`,
      ]);
      expect(await mockProject.all()).toEqual(before);
    },
  );

  it.each(otherLessons)(
    'gives the reason when a quote is not inserted, case %#',
    async (lesson) => {
      const before = await mockProject.all();
      expect(await addQuote(lesson)).toEqual({ settingsAreOpen: true });
      expect(messages()).toEqual([
        `Failed to insert quotes. ${lessonOutsideCourseMessage(lesson)}`,
      ]);
      expect(mockFocus).not.toHaveBeenCalled();
      expect(await mockProject.all()).toEqual(before);
    },
  );

  it.each(otherLessons)(
    'adds a file only to a lesson in the folder of the course, case %#',
    async (lesson) => {
      const before = await mockProject.all();
      const upload = openLesson(lesson);

      const error = await upload('image', 'photo.png', picture).then(
        () => null,
        (reason: unknown) => reason,
      );

      expect(await mockProject.all()).toEqual(before);
      expect(mockStageFile).not.toHaveBeenCalled();
      expect(error).toBeInstanceOf(AuthorError);
      expect(error).toHaveProperty(
        'message',
        lessonOutsideCourseMessage(lesson),
      );
    },
  );
});
