import { fireEvent } from '@testing-library/dom';
import { createFsFromVolume, Volume } from 'memfs';
import {
  addBrowserGaps,
  keepSlideSelectionOnFocus,
  loadEditor,
  nextTurn,
  realTimeout,
} from './editorBundle.spec.helper';
import type {
  DownloadFileData,
  DownloadFilesContent,
} from '@rapid-cmi5/cmi5-build-common';
import type { MDXEditor, MDXEditorMethods } from '@mdxeditor/editor';
import type { ThemeProvider } from '@mui/material';
import type { configureStore } from '@reduxjs/toolkit';
import type * as Ui from '@rapid-cmi5/ui';
import type { NotificationsProvider } from '@toolpad/core';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type { Provider } from 'react-redux';
import type { DownloadFilesForm } from '../design-tools/rapidcmi5_mdx/editors/directives/DownloadFilesForm';
import type { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import type { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
import type * as Exclusive from '../services/course/exclusiveSave';
import { pullRunningMessage } from '../services/course/messages';
import type * as CourseOps from '../services/course/useCourseOperationsUtils';
import type * as GitOps from '../services/git/gitOperations';
import type * as FsInstance from '../services/storage/gitFsInstance';
import type * as Repository from '../services/storage/repository';
import type * as Assets from '../state/course/LessonAssetsContext';
import type * as Lessons from '../state/course/RC5Context';
import type * as CourseHooks from '../state/course/useCourseData';
import type * as Types from '../state/dialogs/CourseBuilderTypes';
import type * as Git from '../state/session/GitContext';
import type * as CourseBuilder from '../state/store/courseBuilderReducer';
import type * as RepoManager from '../state/store/repoManagerReducer';

type Bundle = Pick<
  typeof React,
  'act' | 'createElement' | 'createRef' | 'useCallback' | 'useContext'
> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<
    typeof Ui,
    | 'ApiProviders'
    | 'commonAppReducer'
    | 'commonAppTransReducer'
    | 'FormCrudType'
    | 'lightTheme'
  > &
  Pick<typeof CourseBuilder, 'changeViewMode'> &
  Pick<typeof Repository, 'fsType'> &
  Pick<typeof Types, 'ViewModeEnum'> &
  Pick<typeof Git, 'GitContext' | 'GitContextProvider'> &
  Pick<typeof FsInstance, 'createNewFsInstance'> &
  Pick<typeof GitOps, 'GitOperations'> &
  Pick<typeof CourseOps, 'createNewCourseInFs'> &
  Pick<typeof Exclusive, 'runPull'> &
  Pick<typeof Lessons, 'RC5Context' | 'RC5ContextProvider'> &
  Pick<typeof CourseHooks, 'useCourseData'> &
  Pick<
    typeof Assets,
    'CurrentLessonAssetsContext' | 'CurrentLessonAssetsContextProvider'
  > & {
    configureStore: typeof configureStore;
    courseBuilder: typeof CourseBuilder.default;
    DownloadFilesForm: typeof DownloadFilesForm;
    imagePlugin: typeof imagePlugin;
    MDXEditor: typeof MDXEditor;
    NotificationsProvider: typeof NotificationsProvider;
    Provider: typeof Provider;
    RC5Modals: () => React.JSX.Element;
    RC5VisualEditor: () => React.JSX.Element;
    repoManager: typeof RepoManager.default;
    ThemeProvider: typeof ThemeProvider;
    videoPlugin: typeof videoPlugin;
  };

const entry = `
  export { act, createElement, createRef, useCallback, useContext } from 'react';
  export { createRoot } from 'react-dom/client';
  export { Provider } from 'react-redux';
  export { configureStore } from '@reduxjs/toolkit';
  export { ThemeProvider } from '@mui/material';
  export { NotificationsProvider } from '@toolpad/core';
  export { MDXEditor } from '@mdxeditor/editor';
  export { ApiProviders, commonAppReducer, commonAppTransReducer, FormCrudType, lightTheme } from '@rapid-cmi5/ui';
  export { default as courseBuilder, changeViewMode } from '../state/store/courseBuilderReducer';
  export { default as repoManager } from '../state/store/repoManagerReducer';
  export { fsType } from '../services/storage/repository';
  export { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
  export { GitContext, GitContextProvider } from '../state/session/GitContext';
  export { createNewFsInstance } from '../services/storage/gitFsInstance';
  export { GitOperations } from '../services/git/gitOperations';
  export { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
  export { runPull } from '../services/course/exclusiveSave';
  export { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
  export { useCourseData } from '../state/course/useCourseData';
  export { CurrentLessonAssetsContext, CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';
  export { DownloadFilesForm } from '../design-tools/rapidcmi5_mdx/editors/directives/DownloadFilesForm';
  export { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
  export { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
  export { default as RC5VisualEditor } from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
  export { default as RC5Modals } from '../app/RC5Modals';
`;

let app: Bundle;
let removeBrowserGaps: () => void;

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  app = loadEditor<Bundle>(entry);
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
}, 60_000);

afterAll(() => removeBrowserGaps());

/** Runs an action of the author and lets the page settle. */
const run = async (work: () => unknown) => {
  await app.act(async () => {
    await work();
  });
};

/**
 * Waits in real time, at most ten seconds, until the check passes. A held
 * clock moves by the given step between two checks.
 */
async function waitUntil(check: () => void, step = 0) {
  for (let attempt = 0; ; attempt++) {
    try {
      check();
      return;
    } catch (error) {
      if (attempt >= 1000) throw error;
    }
    await run(() => new Promise<void>((resolve) => realTimeout(resolve, 10)));
    if (step > 0) await wait(step);
  }
}

/** Stops the delays of the page, which then pass only through wait. */
const holdClock = () =>
  jest.useFakeTimers({
    doNotFake: [
      'nextTick',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'performance',
      'hrtime',
    ],
  });
const wait = (milliseconds: number) =>
  run(() => jest.advanceTimersByTime(milliseconds));

/** A promise that stays pending until the case releases it. */
function hold<Value>() {
  let release: (value: Value) => void = () => undefined;
  const held = new Promise<Value>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

const createStore = () =>
  app.configureStore({
    reducer: {
      commonApp: app.commonAppReducer,
      commonAppTrans: app.commonAppTransReducer,
      courseBuilder: app.courseBuilder,
      repoManager: app.repoManager,
    },
    middleware: (getDefault) =>
      getDefault({ serializableCheck: false, immutableCheck: false }),
  });

/**
 * Shows the element with the store, the theme and the messages of the app.
 * @returns A function that closes the page again.
 */
async function openPage(child: React.ReactElement) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = app.createRoot(container);
  const store = createStore();
  store.dispatch(app.changeViewMode(app.ViewModeEnum.Designer));
  const h = app.createElement;
  await run(() =>
    root.render(
      h(app.Provider, {
        store,
        children: h(
          app.ThemeProvider,
          { theme: app.lightTheme },
          h(app.NotificationsProvider, null, child),
        ),
      }),
    ),
  );
  return async () => {
    jest.useRealTimers();
    await run(() => root.unmount());
    container.remove();
  };
}

function find<Type extends Element>(
  selector: string,
  type: new () => Type,
): Type {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Nothing matches ${selector}`);
  }
  return element;
}

/** Clicks as a browser does, which moves the focus before the click. */
async function click(element: HTMLElement) {
  await run(() => element.focus());
  await run(() => fireEvent.click(element));
}

const dialog = () => document.querySelector('[role="dialog"]');

async function clickInDialog(text: string) {
  const button = Array.from(dialog()?.querySelectorAll('button') ?? []).find(
    (candidate) => candidate.textContent === text,
  );
  if (!button) throw new Error(`The dialog has no ${text} button`);
  await click(button);
}

/** The messages that tell the author about a problem. */
const warnings = () =>
  Array.from(
    document.querySelectorAll('.MuiAlert-colorError, .MuiAlert-colorWarning'),
    (alert) => alert.textContent,
  );

/**
 * The app shows one message at a time. When more are waiting, a badge on it
 * tells how many there are, and otherwise the badge is empty.
 */
const messageBadge = () =>
  document.querySelector('.MuiSnackbar-root')
    ? find('.MuiSnackbar-root .MuiBadge-badge', HTMLElement).textContent
    : '';

const guide = new File(['guide'], 'guide.pdf', { type: 'application/pdf' });
const worksheet: DownloadFileData = {
  name: 'Worksheet',
  path: 'worksheet.pdf',
  type: 'application/pdf',
};

const chooseGuide = () =>
  run(() =>
    fireEvent.change(find('input[type="file"]', HTMLInputElement), {
      target: { files: [guide] },
    }),
  );

const rowNames = () =>
  Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name$=".name"]'),
    ({ value }) => value,
  );

describe('a file chosen in the Download Files form', () => {
  const savedPath = './Assets/Downloads/guide-1.pdf';

  it('keeps file actions in settings and the file chooser on the card', async () => {
    const h = app.createElement;
    const close = await openPage(
      h(app.DownloadFilesForm, {
        crudType: app.FormCrudType.edit,
        defaultFormData: { files: [worksheet] },
        contextMenu: h('button', { type: 'button' }, 'Block properties'),
      }),
    );
    try {
      await waitUntil(() => expect(rowNames()).toEqual([worksheet.name]));
      const settings = find(
        '[aria-label="Download file settings"]',
        HTMLButtonElement,
      );
      expect(settings.getAttribute('aria-expanded')).toBe('false');
      expect(
        find('input[type=file]', HTMLInputElement).closest('[hidden]'),
      ).toBeNull();
      await click(settings);
      expect(settings.getAttribute('aria-expanded')).toBe('true');
      expect(find('form', HTMLFormElement).textContent).toContain(
        'Block properties',
      );
    } finally {
      await close();
    }
  });
  const guideRow = {
    name: 'guide.pdf',
    path: 'guide-1.pdf',
    type: 'application/pdf',
  };

  /** Whether the form shows in any common way that it is still working. */
  const showsPending = () => {
    const form = find('form', HTMLFormElement);
    return (
      form.querySelector('[role="progressbar"], [aria-busy="true"]') !== null ||
      /uploading|pending/i.test(form.textContent ?? '')
    );
  };

  /**
   * Chooses a file in a form that already lists one download and submits the
   * form before or after the upload ends. Enter on the number pad submits it
   * from the name field, which jsdom does not imitate.
   */
  async function chooseAndSubmit(submitAt: 'during' | 'after') {
    const upload = hold<string>();
    const uploadAsset = jest.fn(() => upload.held);
    const saves: DownloadFilesContent[] = [];
    const h = app.createElement;
    const close = await openPage(
      h(
        app.CurrentLessonAssetsContext.Provider,
        {
          value: {
            uploadAsset,
            getAsset: async () => undefined,
            getAllAssets: async () => [],
            getLocalFileBlob: async () => null,
            getLocalFileBlobUrl: async () => null,
          },
        },
        h(app.DownloadFilesForm, {
          crudType: app.FormCrudType.edit,
          defaultFormData: { files: [worksheet] },
          onSave: (_activity, data) => saves.push(structuredClone(data)),
        }),
      ),
    );
    try {
      await waitUntil(() => expect(rowNames()).toEqual([worksheet.name]));
      expect(showsPending()).toBe(false);
      holdClock();
      await chooseGuide();
      await waitUntil(() => expect(uploadAsset).toHaveBeenCalledTimes(1));
      const pendingShown = showsPending();
      const submit = () =>
        run(() => fireEvent.submit(find('form', HTMLFormElement)));
      if (submitAt === 'during') await submit();
      // The form saves by itself a second after an edit.
      await wait(1000);
      const savedDuringUpload = saves.slice();

      await run(() => upload.release(savedPath));
      if (submitAt === 'after') await submit();
      else await wait(1000);
      return {
        pendingShown,
        savedDuringUpload,
        lastSave: saves.at(-1),
        pendingShownAtEnd: showsPending(),
      };
    } finally {
      await close();
    }
  }

  describe('when the form is submitted during the upload', () => {
    let result: Awaited<ReturnType<typeof chooseAndSubmit>>;
    beforeAll(async () => {
      result = await chooseAndSubmit('during');
    }, 30_000);

    // The form looks finished during an upload, so the author does not know to wait for the file.
    it.failing('is shown as uploading', () => {
      expect(result.pendingShown).toBe(true);
    });

    // Submitting the form during an upload saves the list of downloads without the new file.
    it.failing('is not left out of a save', () => {
      expect(result.savedDuringUpload).toEqual([]);
    });

    it('is saved once with its uploaded path when the upload ends', () => {
      expect(result.lastSave?.files).toEqual([worksheet, guideRow]);
      expect(result.pendingShownAtEnd).toBe(false);
    });
  });

  it('is saved by a submit after the upload', async () => {
    const { savedDuringUpload, lastSave } = await chooseAndSubmit('after');
    expect(savedDuringUpload).toEqual([]);
    expect(lastSave?.files).toEqual([worksheet, guideRow]);
  }, 30_000);
});

describe.each([
  ['pasted', 'paste', 'clipboardData'],
  ['dropped', 'drop', 'dataTransfer'],
])('three images %s together', (_how, action, property) => {
  const names = ['first.png', 'second.png', 'third.png'];
  const source = (name: string) => `./Assets/Images/${name}`;

  /** Adds the images to a slide whose upload handler refuses some of them. */
  async function addImages(refused: string[]) {
    const ref = app.createRef<MDXEditorMethods>();
    const uploads: string[] = [];
    const imageUploadHandler = async ({ name }: File) => {
      uploads.push(name);
      if (refused.includes(name)) throw new Error('Refused');
      return source(name);
    };
    const close = await openPage(
      app.createElement(app.MDXEditor, {
        ref,
        markdown: 'Opening',
        plugins: [app.imagePlugin({ imageUploadHandler })],
      }),
    );
    try {
      const items = names.map((name) => {
        const file = new File(['image'], name, { type: 'image/png' });
        return { kind: 'file', type: file.type, getAsFile: () => file };
      });
      // jsdom has no clipboard or drag data, so the event carries the files.
      const event = new Event(action, { bubbles: true, cancelable: true });
      Object.defineProperty(event, property, {
        value: { items, files: [], types: ['Files'], getData: () => '' },
      });
      await run(() =>
        fireEvent(find('[contenteditable="true"]', HTMLElement), event),
      );
      await waitUntil(() => {
        expect(uploads).toEqual(names);
        expect(warnings()).toHaveLength(refused.length);
      });
      await run(() => new Promise<void>((resolve) => nextTurn(resolve)));
      const text = ref.current?.getMarkdown() ?? '';
      expect(text).toMatch(/^Opening/);
      return {
        sources: Array.from(text.matchAll(/ src="([^"]*)"/g), ([, src]) => src),
        // The wording is free, so each message is reduced to the files it names.
        namesInWarnings: warnings().map((warning) =>
          Array.from(new Set(warning?.match(/[\w.-]+\.png/g))),
        ),
        messageBadge: messageBadge(),
      };
    } finally {
      await close();
    }
  }

  it('are all inserted when every upload succeeds', async () => {
    expect(await addImages([])).toEqual({
      sources: names.map(source),
      namesInWarnings: [],
      messageBadge: '',
    });
  });

  describe('when the second upload is refused', () => {
    let result: Awaited<ReturnType<typeof addImages>>;
    beforeAll(async () => {
      result = await addImages(['second.png']);
    }, 30_000);

    it('keep the two that were uploaded', () => {
      expect(result.sources).toEqual([
        source('first.png'),
        source('third.png'),
      ]);
    });

    it('name only the refused one in the message', () => {
      const { namesInWarnings, messageBadge } = result;
      expect({ namesInWarnings, messageBadge }).toEqual({
        namesInWarnings: [['second.png']],
        messageBadge: '',
      });
    });
  });
});

describe.each([
  ['pasted', 'paste', 'clipboardData'],
  ['dropped', 'drop', 'dataTransfer'],
])('three videos %s together', (_how, action, property) => {
  const names = ['first.mp4', 'second.mp4', 'third.mp4'];
  const source = (name: string) => `./Assets/Videos/${name}`;

  /** Adds the videos to a slide whose upload handler refuses some of them. */
  async function addVideos(refused: string[]) {
    const ref = app.createRef<MDXEditorMethods>();
    const uploads: string[] = [];
    const videoUploadHandler = async ({ name }: File) => {
      uploads.push(name);
      if (refused.includes(name)) throw new Error('Refused');
      return source(name);
    };
    const close = await openPage(
      app.createElement(app.MDXEditor, {
        ref,
        markdown: 'Opening',
        plugins: [app.videoPlugin({ videoUploadHandler })],
      }),
    );
    try {
      const items = names.map((name) => {
        const file = new File(['video'], name, { type: 'video/mp4' });
        return { kind: 'file', type: file.type, getAsFile: () => file };
      });
      // jsdom has no clipboard or drag data, so the event carries the files.
      const event = new Event(action, { bubbles: true, cancelable: true });
      Object.defineProperty(event, property, {
        value: { items, files: [], types: ['Files'], getData: () => '' },
      });
      await run(() =>
        fireEvent(find('[contenteditable="true"]', HTMLElement), event),
      );
      await waitUntil(() => {
        expect(uploads).toEqual(names);
        expect(warnings()).toHaveLength(refused.length > 0 ? 1 : 0);
      });
      await run(() => new Promise<void>((resolve) => nextTurn(resolve)));
      const text = ref.current?.getMarkdown() ?? '';
      expect(text).toMatch(/^Opening/);
      return {
        sources: Array.from(text.matchAll(/ src="([^"]*)"/g), ([, src]) => src),
        warnings: warnings(),
        messageBadge: messageBadge(),
      };
    } finally {
      await close();
    }
  }

  it.each([
    ['none is refused', [], names, []],
    [
      'the second is refused',
      ['second.mp4'],
      ['first.mp4', 'third.mp4'],
      ['Failed to upload second.mp4. Please try again.'],
    ],
    [
      'all are refused',
      names,
      [],
      ['Failed to upload first.mp4, second.mp4, third.mp4. Please try again.'],
    ],
  ])(
    'keep the uploaded ones and name the others when %s',
    async (_when, refused, kept, messages) => {
      expect(await addVideos(refused)).toEqual({
        sources: kept.map(source),
        warnings: messages,
        messageBadge: '',
      });
    },
  );
});

describe('in a slide of a saved course', () => {
  const lesson = '/inBrowser/sandbox/alpha/intro';
  const slideText = [
    'Files',
    `:::download\n\`\`\`json\n${JSON.stringify({ files: [worksheet] }, null, 2)}\n\`\`\`\n:::`,
  ].join('\n\n');

  let disk: ReturnType<typeof createFsFromVolume>;
  let git: React.ContextType<typeof Git.GitContext>;
  let lessons: React.ContextType<typeof Lessons.RC5Context>;
  let imageUploads: string[];

  /** Gives the cases the contexts, and opens the lesson as the page does. */
  function Probe() {
    git = app.useContext(app.GitContext);
    lessons = app.useContext(app.RC5Context);
    app.useCourseData();
    return null;
  }

  /** Notes each image that the editor uploads and passes the call on unchanged. */
  function UploadRecorder({ children }: React.PropsWithChildren) {
    const assets = app.useContext(app.CurrentLessonAssetsContext);
    const { uploadAsset } = assets;
    const recordUpload = app.useCallback<typeof uploadAsset>(
      (type, fileName, data) => {
        if (type === 'image') imageUploads.push(fileName);
        return uploadAsset(type, fileName, data);
      },
      [uploadAsset],
    );
    return app.createElement(
      app.CurrentLessonAssetsContext.Provider,
      { value: { ...assets, uploadAsset: recordUpload } },
      children,
    );
  }

  /** Opens the sandbox with a course whose only slide has a download. */
  async function openSlide() {
    imageUploads = [];
    const fsInstance = app.createNewFsInstance(false);
    disk = createFsFromVolume(new Volume());
    fsInstance.fs = disk;
    // The files are in memory, so there is no browser storage to mount.
    fsInstance.isBrowserFsLoaded = true;
    const r = { repoName: 'sandbox', fileSystemType: app.fsType.inBrowser };
    await new app.GitOperations(fsInstance).initGitRepo(r);
    await app.createNewCourseInFs({
      r,
      fsInstance,
      courseTitle: 'alpha',
      coursePath: 'alpha',
      courseAu: 'intro',
      courseDescription: 'alpha',
      courseId: 'https://example.com/alpha',
      baseSlideTitle: 'Start',
      baseSlideContent: slideText,
    });
    const h = app.createElement;
    const close = await openPage(
      h(app.ApiProviders, {
        children: h(
          app.GitContextProvider,
          null,
          h(
            app.RC5ContextProvider,
            null,
            h(Probe),
            h(app.RC5Modals),
            h(
              app.CurrentLessonAssetsContextProvider,
              null,
              h(UploadRecorder, null, h(app.RC5VisualEditor)),
            ),
          ),
        ),
      }),
    );
    // This is what Launch Sandbox does.
    await run(() => git.openSandbox());
    await waitUntil(() => {
      expect(git.isGitLoaded).toBe(true);
      expect(git.directoryTree.map(({ id }) => id)).toContain('alpha');
      expect(rowNames()).toEqual([worksheet.name]);
      expect(saveButton().disabled).toBe(true);
    });
    return close;
  }

  const saveButton = () =>
    find('button[aria-label="Save Files"]', HTMLButtonElement);
  const filesIn = (folder: string) =>
    disk.existsSync(`${lesson}/${folder}`)
      ? disk.readdirSync(`${lesson}/${folder}`)
      : [];

  /** Holds the next write into the folder until the case releases it. */
  function holdWrite(folder: string) {
    const { held, release } = hold<void>();
    const { promises } = disk;
    const write = promises.writeFile;
    const started: string[] = [];
    promises.writeFile = async (...args) => {
      const path = String(args[0]);
      if (path.startsWith(`${lesson}/${folder}/`)) {
        started.push(path);
        await held;
      }
      return write.apply(promises, args);
    };
    return { started, release };
  }

  /** Saves without a commit in the save dialog. */
  async function confirmSave() {
    const option = '[role="dialog"] input[name="shouldAutoCommit"]';
    // Another dialog is open while the app reads where the project goes.
    await waitUntil(() =>
      expect(document.querySelector(option)).not.toBeNull(),
    );
    const commit = find(option, HTMLInputElement);
    if (commit.checked) await click(commit);
    await clickInDialog('Save');
    await waitUntil(() => expect(dialog()).toBeNull());
  }

  /** Saves for as long as the editor offers it to the author. */
  async function saveWhileOffered() {
    for (let saves = 0; saves < 3; saves++) {
      if (!dialog()) {
        if (saveButton().disabled) return;
        await click(saveButton());
        await waitUntil(() => expect(dialog()).not.toBeNull());
      }
      await confirmSave();
    }
    throw new Error('The editor still offers to save after three saves');
  }

  function savedDownloads(): DownloadFileData[] {
    const text = String(disk.readFileSync(`${lesson}/start.md`, 'utf8'));
    const block = /:::download\n```json\n([\s\S]*?)\n```\n:::/.exec(text);
    if (!block) throw new Error(`The saved slide has no downloads:\n${text}`);
    return JSON.parse(block[1]).files;
  }

  describe.each(['while the save dialog is open', 'after the save'])(
    'a download that is still uploading at Save Files and ends %s',
    (end) => {
      let downloads: DownloadFileData[];
      beforeAll(async () => {
        const close = await openSlide();
        try {
          holdClock();
          // Save Files only opens for a slide that has another edit.
          const name = find('input[name="files[0].name"]', HTMLInputElement);
          await run(() => name.focus());
          await run(() =>
            fireEvent.change(name, { target: { value: 'Exercise' } }),
          );
          await run(() => name.blur());
          await wait(1000);
          expect(saveButton().disabled).toBe(false);

          const upload = holdWrite('Assets/Downloads');
          await chooseGuide();
          await waitUntil(() => expect(upload.started).toHaveLength(1));
          await click(saveButton());
          if (end === 'after the save' && dialog()) await confirmSave();

          await run(() => upload.release());
          // The form puts the file into the slide a second after the upload,
          // and the editor offers to save the slide after another one.
          await waitUntil(
            () => expect(lessons.getMarkdownData()).toContain(guide.name),
            100,
          );
          await wait(1000);
          await saveWhileOffered();
          expect(filesIn('Assets/Downloads')).toEqual([guide.name]);
          downloads = savedDownloads();
          expect(downloads[0]).toEqual({ ...worksheet, name: 'Exercise' });
        } finally {
          await close();
        }
      }, 30_000);

      it('is linked once in the saved slide', () => {
        expect(downloads.slice(1)).toEqual([
          { name: guide.name, path: guide.name, type: guide.type },
        ]);
      });
    },
  );

  it('leaves out a picture that is pasted during a pull and says why', async () => {
    const close = await openSlide();
    const { held, release } = hold<void>();
    const pulling = app.runPull(() => held);
    try {
      const file = new File(['picture'], 'late.png', { type: 'image/png' });
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: {
          items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
          files: [],
          types: ['Files'],
          getData: () => '',
        },
      });
      const slide = find('[contenteditable="true"]', HTMLElement);
      await run(() => slide.focus());
      await run(() => fireEvent(slide, event));
      await waitUntil(() => expect(warnings()).toHaveLength(1));

      expect(warnings()[0]).toContain(pullRunningMessage);
      expect(imageUploads).toEqual([]);
      expect(filesIn('Assets/Images')).toEqual([]);
      expect(lessons.getMarkdownData()).not.toContain('late');
    } finally {
      release();
      await pulling;
      await close();
    }
  }, 30_000);

  describe('a quote with the default avatar', () => {
    const avatar = 'quoteAuthorPlaceholder.png';
    const picture = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
    // jsdom has no fetch, so the answers come from Node.
    const { Response }: typeof globalThis = process
      .getBuiltinModule('node:vm')
      .runInThisContext('globalThis');
    const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

    /** Inserts the quote while the download of the avatar gets the answer. */
    async function insertQuote(answer: Response) {
      const fetchAvatar = jest.fn(async () => answer);
      Object.defineProperty(globalThis, 'fetch', {
        configurable: true,
        value: fetchAvatar,
      });
      const close = await openSlide();
      const restoreFocus = keepSlideSelectionOnFocus();
      try {
        await run(() => find('[contenteditable="true"]', HTMLElement).focus());
        const insert = find('button[aria-label="Insert"]', HTMLButtonElement);
        await run(() => fireEvent.click(insert));
        const quote = find(
          '[role="option"][aria-label="Attributed quote"]',
          HTMLElement,
        );
        await run(() => fireEvent.click(quote));
        await waitUntil(() => expect(dialog()?.textContent).toContain('Apply'));
        expect(warnings()).toEqual([]);
        await clickInDialog('Apply');
        // The dialog says that it is saving until the picture is stored or
        // refused, also when a message is already shown.
        await waitUntil(() => {
          expect(fetchAvatar).toHaveBeenCalledTimes(1);
          expect(dialog()?.textContent ?? '').not.toContain('Saving...');
        });
        return {
          warnings: warnings(),
          messageBadge: messageBadge(),
          uploads: imageUploads.slice(),
          pictures: filesIn('Assets/Images'),
          text: lessons.getMarkdownData(),
        };
      } finally {
        restoreFocus();
        await close();
        if (originalFetch) {
          Object.defineProperty(globalThis, 'fetch', originalFetch);
        } else {
          Reflect.deleteProperty(globalThis, 'fetch');
        }
      }
    }

    it('gets the downloaded picture', async () => {
      const result = await insertQuote(
        new Response(picture, { headers: { 'content-type': 'image/png' } }),
      );
      expect(result.warnings).toEqual([]);
      expect(result.messageBadge).toBe('');
      expect(result.uploads).toEqual([avatar]);
      expect(result.pictures).toEqual([avatar]);
      expect(
        disk.readFileSync(`${lesson}/Assets/Images/${avatar}`, 'hex'),
      ).toBe(Buffer.from(picture).toString('hex'));
      expect(result.text).toContain(`avatar="./Assets/Images/${avatar}"`);
    }, 30_000);

    describe.each([
      ['when the picture is not found', 404],
      ['when a page is answered in place of the picture', 200],
    ])('%s', (_when, status) => {
      let result: Awaited<ReturnType<typeof insertQuote>>;
      beforeAll(async () => {
        result = await insertQuote(
          new Response('<!doctype html><h1>Not Found</h1>', {
            status,
            headers: { 'content-type': 'text/html' },
          }),
        );
      }, 30_000);

      // The wording is free, but it names the avatar or the quote, says that
      // something failed and is not the text of an exception.
      const readableFailure =
        /^(?!.*(?:Error:|undefined|\bnull\b|\[object|<\w))(?=.*(?:avatar|insert|quote))(?=.*(?:fail|unable|cannot|can['’]t|could|\bnot\b))/i;

      it('says that the avatar or the quote failed', () => {
        const { warnings, messageBadge } = result;
        expect({ warnings, messageBadge }).toEqual({
          warnings: [expect.stringMatching(readableFailure)],
          messageBadge: '',
        });
      });

      it('uploads nothing', () => {
        expect(result.uploads).toEqual([]);
      });

      it('stores no picture', () => {
        expect(result.pictures).toEqual([]);
      });
    });
  });
});
