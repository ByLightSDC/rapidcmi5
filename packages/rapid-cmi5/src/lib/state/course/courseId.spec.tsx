import { useContext } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { CourseData, parseCourseDataYaml } from '@rapid-cmi5/cmi5-build-common';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import { join } from 'path-browserify';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import CreateCourseForm from '../../design-tools/course-builder/modals/courses/CreateCourseForm';
import {
  courseUnreadableMessage,
  nameInProjectMessage,
} from '../../services/course/messages';
import {
  createNewCourseFS,
  findAllCourses,
  renameCourseInFs,
} from '../../services/course/useCourseOperationsUtils';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { createCourseModalId } from '../dialogs/constants';
import { otherCourseOpenMessage } from '../session/constants';
import { GitContext, GitContextProvider } from '../session/GitContext';
import courseBuilder, {
  isDisplayDirty,
  isFirstSaveNeeded,
  saveSlideContent,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import type { RootState } from '../store/store';
import { RC5Context, RC5ContextProvider } from './RC5Context';

jest.mock('../session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/repo';
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const oldId = 'https://example.com/field';

const createStore = () =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let git: React.ContextType<typeof GitContext>;
let lessons: React.ContextType<typeof RC5Context>;

const Probe = () => {
  git = useContext(GitContext);
  lessons = useContext(RC5Context);
  return null;
};

// The result of act is not a full promise, so it cannot be passed to expect.
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};

const makeCourse = (courseTitle = 'field'): CourseData => ({
  courseTitle,
  courseId: oldId,
  courseDescription: '',
  rc5Version: '0.0.1',
  blocks: [
    {
      blockName: 'North',
      aus: [
        {
          auName: 'Map',
          dirPath: `${courseTitle}/map`,
          slides: [
            { slideTitle: 'Start', filepath: `${courseTitle}/map/start.md` },
          ],
        },
      ],
    },
  ],
});

/** Puts a course in the project, with this line in place of its course id. */
const writeCourse = (idLine: string) => {
  const { courseId: _, ...course } = makeCourse();
  volume.fromJSON({
    [`${disk}/field/RC5.yaml`]: `${idLine}\n${YAML.stringify(course)}`,
    [`${disk}/field/map/start.md`]: '# Start',
  });
};

const openProject = async (form?: React.ReactNode) => {
  store = createStore();
  store.dispatch(setCurrentRepo(repo.repoName));
  const theme = { ...createTheme(), nav: {}, button: {}, input: {} };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <RC5ContextProvider>
            <Probe />
            {form}
          </RC5ContextProvider>
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
  // Selecting a course loads it a second time.
  await run(() => new Promise((resolve) => setTimeout(resolve, 300)));
};

const openCourse = async (name = 'field') => {
  await run(() => git.handleLoadCourse(name));
  await waitFor(() =>
    expect(store.getState().courseBuilder.courseSource?.basePath).toBe(name),
  );
};

/** Changes the open slide and saves the course as the Save Files button does. */
const changeAndSave = async (content: string) => {
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content }));
  });
  await run(() => lessons.saveCourseFile());
};

const savedId = (name = 'field') =>
  (
    YAML.parse(
      `${volume.readFileSync(`${disk}/${name}/RC5.yaml`, 'utf8')}`,
    ) as CourseData
  ).courseId;

/** Builds the package of the course. */
const buildPackage = async () => {
  const blob = await fs.withBuildFolder(async (folder) => {
    // The exporter copies these player files into each lesson folder.
    for (const name of ['index.html', 'cfg.json', 'favicon.ico']) {
      await fs.fs.promises.writeFile(join(folder, name), '{}');
    }
    return fs.buildCmi5CourseBlob(repo, 'field', folder);
  });
  return JSZip.loadAsync(blob);
};

/** Exports the course and returns the ids of the two files that hold them. */
const exportIds = async () => {
  const archive = await buildPackage();
  const read = async (name: string) =>
    (await archive.file(name)?.async('string')) ?? '';
  const manifest = new DOMParser().parseFromString(
    await read('cmi5.xml'),
    'application/xml',
  );
  const schema = JSON.parse(await read('UCC_Schema.json'));
  return {
    manifest: Array.from(
      manifest.querySelectorAll('course, block, au'),
      (element) => element.getAttribute('id'),
    ),
    schema: [schema.id, ...schema.aus.map(({ id }: { id: string }) => id)],
  };
};

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  // The encoder of the test environment returns an array of another realm,
  // which the file system in memory would write as a list of numbers.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
});

afterEach(() => jest.restoreAllMocks());

describe('Save', () => {
  it('leaves the ids of a course without a UUID as they were in its package', async () => {
    writeCourse(`courseId: ${oldId}`);
    const before = await exportIds();
    expect(before).toEqual({
      manifest: [oldId, `${oldId}/north`, `${oldId}/north/map`],
      schema: [oldId, `${oldId}/north/map`],
    });
    await openProject();
    await openCourse();

    await changeAndSave('# Changed');

    expect(volume.readFileSync(`${disk}/field/map/start.md`, 'utf8')).toBe(
      '# Changed',
    );
    expect(savedId()).toBe(oldId);
    expect(await exportIds()).toEqual(before);
  });

  // The library that writes the course file takes each of these for a text
  // without quotes. The one that lists the courses takes it for a number.
  it.each(['1_000', '0b1010', '+0x1F', '1_0.5'])(
    'keeps a course with the id %s in the list and in its package',
    async (id) => {
      writeCourse(`courseId: '${id}'`);
      await openProject();
      await openCourse();

      await changeAndSave('# Changed');

      const courses = await findAllCourses({ r: repo, fsInstance: fs });
      // A course that the list cannot read has a mark here.
      expect(courses).toEqual([{ basePath: 'field', courseTitle: 'field' }]);
      expect(savedId()).toBe(id);
      // This is how the player reads the course file.
      const files = (await buildPackage()).file(/RC5\.yaml$/);
      expect(files).toHaveLength(1);
      expect(parseCourseDataYaml(await files[0].async('string')).courseId).toBe(
        id,
      );

      cleanup();
      await openProject();
      await openCourse();
      await changeAndSave('# Changed again');
      expect(volume.readFileSync(`${disk}/field/map/start.md`, 'utf8')).toBe(
        '# Changed again',
      );
      expect(savedId()).toBe(id);

      await renameCourseInFs({
        r: repo,
        fsInstance: fs,
        oldCoursePath: 'field',
        newCourseTitle: 'moved',
      });
      const renamed = await findAllCourses({ r: repo, fsInstance: fs });
      expect(renamed).toEqual([{ basePath: 'moved', courseTitle: 'moved' }]);
      expect(savedId('moved')).toBe(id);
    },
  );

  it('never reaches a course with a number as its id, which is not opened', async () => {
    writeCourse('courseId: 1234');
    const file = `${disk}/field/RC5.yaml`;
    const before = volume.readFileSync(file, 'utf8');
    await openProject();

    await expect(run(() => git.handleLoadCourse('field'))).rejects.toThrow(
      courseUnreadableMessage('field'),
    );
    await expect(lessons.saveCourseFile()).rejects.toThrow(
      otherCourseOpenMessage,
    );

    expect(volume.readFileSync(file, 'utf8')).toBe(before);
  });

  const newId = new RegExp(`^/${uuid}$`);
  const noIds = [
    ['no id', ''],
    ['an id without a value', 'courseId:'],
  ];
  const blankIds = [
    ['an empty id', "courseId: ''"],
    ['an id of spaces', "courseId: '  '"],
  ];
  const needsFirstSave = () => isFirstSaveNeeded(store.getState() as RootState);

  it.each([...noIds, ...blankIds])(
    'gives a course with %s one id, once',
    async (_name, idLine) => {
      writeCourse(idLine);
      await openProject();
      await openCourse();
      const { saveCourseFile } = lessons;

      await run(() => saveCourseFile());
      const id = savedId();
      expect(id).toMatch(newId);
      expect(await exportIds()).toEqual({
        manifest: [id, `${id}/north`, `${id}/north/map`],
        schema: [id, `${id}/north/map`],
      });
      expect(needsFirstSave()).toBe(false);

      // The callback of the first render does not know the new id.
      await run(() => saveCourseFile());
      await changeAndSave('# Changed');
      expect(savedId()).toBe(id);
    },
  );

  it.each(noIds)(
    'is asked for before a course with %s is exported',
    async (_name, idLine) => {
      writeCourse(idLine);
      const file = `${disk}/field/RC5.yaml`;
      const before = volume.readFileSync(file, 'utf8');

      await expect(exportIds()).rejects.toThrow('Save the course first.');

      expect(volume.readFileSync(file, 'utf8')).toBe(before);
      await openProject();
      await openCourse();
      // The Save Files button is in use before the author changes anything.
      expect(needsFirstSave()).toBe(true);
    },
  );

  it.each(blankIds)(
    'is not needed to export a course with %s as it is',
    async (_name, idLine) => {
      writeCourse(idLine);
      const id = savedId();

      expect(await exportIds()).toEqual({
        manifest: [id, `${id}/north`, `${id}/north/map`],
        schema: [id, `${id}/north/map`],
      });

      await openProject();
      await openCourse();
      expect(needsFirstSave()).toBe(false);
    },
  );

  describe.each([
    ['', 'field', new RegExp(`^${oldId}$`)],
    [' that still names the folder it was copied from', 'other', newId],
  ])('after a rename of a course%s', (_place, folder, idAfterLoss) => {
    /** Puts a course in the project of which the paths start with a folder. */
    const openCopy = async (idLine: string) => {
      writeCourse(idLine);
      const file = `${disk}/field/RC5.yaml`;
      const text = String(volume.readFileSync(file, 'utf8'));
      volume.writeFileSync(file, text.replaceAll('field/', `${folder}/`));
      await openProject();
      await openCourse();
    };
    const rename = async (changedOutside = false) => {
      const moving = git.handleRenameCourse('moved');
      if (changedOutside && folder === 'field')
        fireEvent.click(
          await screen.findByRole('button', { name: 'Save mine' }),
        );
      await run(() => moving);
      await openCourse('moved');
    };

    it.each([...noIds, ...blankIds])(
      'gives a course with %s its id, which the rename leaves as it was',
      async (_name, idLine) => {
        await openCopy(idLine);
        const before = YAML.parse(
          String(volume.readFileSync(`${disk}/field/RC5.yaml`, 'utf8')),
        );

        await rename();

        const after = YAML.parse(
          String(volume.readFileSync(`${disk}/moved/RC5.yaml`, 'utf8')),
        );
        expect('courseId' in after).toBe('courseId' in before);
        expect(after.courseId).toBe(before.courseId);

        await changeAndSave('# Changed');
        expect(savedId('moved')).toMatch(newId);
      },
    );

    it.each([...noIds, ...blankIds])(
      'has the id of what was renamed when the file on disk now has %s',
      async (_name, idLine) => {
        await openCopy(`courseId: ${oldId}`);
        const file = `${disk}/field/RC5.yaml`;
        const text = String(volume.readFileSync(file, 'utf8'));
        volume.writeFileSync(file, text.replace(/^courseId: .*$/m, idLine));

        // The rename saves the open course first, unless no save would accept its
        // paths. Then it takes the files, which can be those of another course.
        await rename(true);
        await changeAndSave('# Changed');

        expect(savedId('moved')).toMatch(idAfterLoss);
      },
    );
  });

  it('keeps the new id when the first save fails', async () => {
    writeCourse("courseId: ''");
    await openProject();
    await openCourse();
    jest.spyOn(fs, 'updateFile').mockRejectedValueOnce(new Error('Disk full'));
    await expect(run(() => lessons.saveCourseFile())).rejects.toThrow(
      'Disk full',
    );
    const { courseId } = store.getState().courseBuilder.courseData;
    expect(courseId).toMatch(newId);
    // The Save Files button stays in use for another try.
    expect(isDisplayDirty(store.getState() as RootState)).toBe(true);

    await run(() => lessons.saveCourseFile());

    expect(savedId()).toBe(courseId);
  });
});

describe('a new course', () => {
  const form = (
    <CreateCourseForm
      defaultData={{
        courseName: '',
        courseDescription: '',
        courseId: 'https://',
        firstAuName: 'Introduction',
      }}
      modalObj={{ type: createCourseModalId, id: null, name: null }}
      handleCloseModal={jest.fn()}
      handleModalAction={jest.fn()}
    />
  );
  const ownId = new RegExp(`^${oldId}/${uuid}$`);

  const submit = async () => {
    for (const [field, value] of [
      ['courseName', 'created'],
      ['courseId', oldId],
    ]) {
      await run(() =>
        fireEvent.change(screen.getByTestId(`field-${field}`), {
          target: { value },
        }),
      );
    }
    const button = screen.getByRole('button', { name: 'Create' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    await run(() => fireEvent.click(button));
    await waitFor(() =>
      expect(volume.existsSync(`${disk}/created/RC5.yaml`)).toBe(true),
    );
    await run(() => new Promise((resolve) => setTimeout(resolve, 300)));
  };

  /** Saves the new course and expects the id that it was created with. */
  const expectSaveKeepsId = async (name: string) => {
    const id = savedId(name);
    expect(id).toMatch(ownId);
    await openCourse(name);
    await changeAndSave('# Changed');
    expect(savedId(name)).toBe(id);
  };

  it('has an id of its own from the create form', async () => {
    await openProject(form);

    await submit();

    await expectSaveKeepsId('created');
  });

  it('has an id of its own when it is imported from a package', async () => {
    const packagedId = 'https://example.com/packaged';
    const zip = new JSZip();
    const folder = 'compiled_course/blocks/original';
    zip.file(
      `${folder}/RC5.yaml`,
      YAML.stringify({ ...makeCourse('original'), courseId: packagedId }),
    );
    zip.file(`${folder}/map/start.md`, '# Start');
    const content = await zip.generateAsync({ type: 'arraybuffer' });
    // The File of the test environment cannot be read as an array buffer.
    const file = Object.assign(new File(['zip'], 'original.zip'), {
      arrayBuffer: async () => content,
    });
    await openProject(form);
    const input = document.querySelector('input[type="file"]');
    if (!input) throw new Error('The form has no file field.');
    await run(() => fireEvent.change(input, { target: { files: [file] } }));

    await submit();

    await expectSaveKeepsId('created');
  });

  it('has an id of its own from a desktop client, also for an id in use', async () => {
    for (const name of ['one', 'two']) {
      await createNewCourseFS({
        course: makeCourse(name),
        r: repo,
        fsInstance: fs,
      });
    }
    expect(savedId('one')).not.toBe(savedId('two'));
    await openProject();

    await expectSaveKeepsId('one');
    await expectSaveKeepsId('two');
  });

  it.each([
    ['the same request again', 'Field Work', 'Field Work'],
    ['another title with the same folder name', 'Field Work', 'Field: work!'],
  ])(
    'leaves every file as it is when a desktop client sends %s',
    async (_name, first, second) => {
      const send = (title: string) =>
        createNewCourseFS({
          course: { ...makeCourse(), courseTitle: title },
          r: repo,
          fsInstance: fs,
        });
      await send(first);
      const before = volume.toJSON();
      expect(savedId('field-work')).toMatch(ownId);

      await expect(send(second)).rejects.toThrow(
        nameInProjectMessage('field-work'),
      );

      expect(volume.toJSON()).toEqual(before);
    },
  );

  describe('from a desktop client that sends an id with a UUID', () => {
    const bareId = '0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69';
    const published = `${oldId}/${bareId}`;
    const create = (name: string, courseId = published) =>
      createNewCourseFS({
        course: { ...makeCourse(name), courseId },
        r: repo,
        fsInstance: fs,
      });

    it.each([
      published,
      bareId,
      bareId.toUpperCase(),
      `urn:uuid:${bareId}`,
      `field-${bareId}`,
      `${published}/second-edition`,
    ])('has the given id %s, which Save keeps', async (courseId) => {
      await createNewCourseFS({
        course: makeCourse('other'),
        r: repo,
        fsInstance: fs,
      });
      volume.fromJSON({ [`${disk}/broken/RC5.yaml`]: 'blocks: [' });

      const id = await create('field', courseId);

      expect(savedId()).toBe(courseId);
      expect(id).toBe(courseId);
      await openProject();
      await openCourse();
      await changeAndSave('# Changed');
      expect(savedId()).toBe(courseId);
    });

    it.each(['first', 'group/first'])(
      'has an id of its own when the course in %s uses the given one',
      async (folder) => {
        const course = { ...makeCourse(folder), courseId: published };
        volume.fromJSON({
          [`${disk}/${folder}/RC5.yaml`]: YAML.stringify(course),
        });

        const id = await create('field');

        expect(id).toMatch(new RegExp(`^${published}/${uuid}$`));
        expect(savedId()).toBe(id);
        expect(savedId(folder)).toBe(published);
      },
    );
  });
});
