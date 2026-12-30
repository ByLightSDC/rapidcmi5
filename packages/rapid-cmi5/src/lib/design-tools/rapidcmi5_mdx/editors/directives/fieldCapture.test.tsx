import { setImmediate } from 'timers';
import { fireEvent, screen } from '@testing-library/dom';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as Ui from '@rapid-cmi5/ui';
import type { FootnoteReference } from 'mdast';

type Bundle = typeof Editor &
  Pick<
    typeof Lexical,
    | '$createParagraphNode'
    | '$createTextNode'
    | '$getRoot'
    | '$isElementNode'
    | '$isTextNode'
    | 'CLEAR_HISTORY_COMMAND'
    | 'getNearestEditorFromDOMNode'
    | 'KEY_BACKSPACE_COMMAND'
    | 'KEY_DELETE_COMMAND'
    | 'REDO_COMMAND'
    | 'TextNode'
    | 'UNDO_COMMAND'
  > &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<
    typeof Ui,
    | 'captureFields'
    | 'flushPendingFields'
    | 'getFieldDrafts'
    | 'takeFieldDrafts'
  > & {
    FootnoteReferenceNode: new (
      mdastNode: FootnoteReference,
      label: string,
    ) => Lexical.LexicalNode;
    /** Shows the blocks as a learner sees them, or their forms again. */
    setPreview: (open: boolean) => void;
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
    ) => React.ReactElement;
    guard: (root: Lexical.LexicalEditor) => React.ReactElement;
  };

// Jest substitutes the editor, so bundle the browser modules together outside jsdom.
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, directivesPlugin, codeBlockPlugin, realmPlugin } from '@mdxeditor/editor';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { Provider } from 'react-redux';
        import { ThemeProvider } from '@mui/material/styles';
        import * as ui from '@rapid-cmi5/ui';
        import { store } from '../../../../state/store/store';
        import { ActivityDirectiveDescriptor } from './ActivityDirectiveDescriptor';
        import { LayoutBoxDirectiveDescriptor } from './layout-box/LayoutBoxDirectiveDescriptor';
        import { useAskBeforeUnload } from '../../../../services/storage/useAskBeforeUnload';
        import { imageUploadHandler$ } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/image/methods';
        export { FootnoteReferenceNode } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/footnote/FootnoteReferenceNode';
        export * from '@mdxeditor/editor';
        export { CLEAR_HISTORY_COMMAND, $createParagraphNode, $createTextNode, $getRoot, $isElementNode, $isTextNode, getNearestEditorFromDOMNode, KEY_BACKSPACE_COMMAND, KEY_DELETE_COMMAND, REDO_COMMAND, TextNode, UNDO_COMMAND } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';
        export { captureFields, flushPendingFields, getFieldDrafts, takeFieldDrafts } from '@rapid-cmi5/ui';

        const directiveDescriptors = [
          ActivityDirectiveDescriptor,
          LayoutBoxDirectiveDescriptor,
          ...Object.entries(ui).filter(([key]) => key.endsWith('DirectiveDescriptor')).map(([, value]) => value)
        ];
        function Guard({ root }) {
          useAskBeforeUnload(ui.useHasFieldDrafts(root));
          return null;
        }
        export const guard = (root) => <Guard root={root} />;
        export let setPreview;
        export function slide(ref) {
          const edit = realmPlugin({ init: realm => {
            setPreview = open => realm.pub(ui.editorInPlayback$, open);
            setPreview(false);
            realm.pub(imageUploadHandler$, async file => './' + file.name);
          } });
          return <ThemeProvider theme={ui.lightTheme}>
            <Provider store={store}><QueryClientProvider client={new QueryClient()}>
              <MDXEditor ref={ref} markdown="Ready" plugins={[
                edit(), directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
                ui.rc5TablePlugin(),
                ui.footnotePlugin({
                  footnoteDefinitionEditorDescriptors: [ui.FootnoteDefinitionDescriptor],
                  footnoteReferenceEditorDescriptors: [ui.FootnoteReferenceDescriptor],
                }),
                codeBlockPlugin({codeBlockEditorDescriptors: [
                  { priority: 0, match: () => true, Editor: ({ code }) => code },
                ]}),
              ]} />
            </QueryClientProvider></Provider>
          </ThemeProvider>;
        }
      `,
      loader: 'jsx',
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'iife',
    globalName: 'installedEditor',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"test"', global: 'globalThis' },
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.ttf': 'empty' },
    external: ['crypto', 'fs', 'os', 'path', 'stream', 'util'],
    outfile: 'editor.js',
    write: false,
  };
  const code = execFileSync(
    process.execPath,
    [
      '-e',
      `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    process.stdout.write(result.outputFiles.find(file => file.path.endsWith('.js')).text);
  `,
    ],
    { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 28 },
  );
  const script = document.createElement('script');
  let loaded: Bundle | undefined;
  Object.assign(script, {
    require,
    ready: (modules: Bundle) => {
      loaded = modules;
    },
  });
  script.textContent = `((require) => {
    ${code}
    document.currentScript.ready(installedEditor);
  })(document.currentScript.require);`;
  try {
    document.head.appendChild(script);
    if (!loaded) throw new Error('The editor bundle did not load');
    return loaded;
  } finally {
    script.remove();
  }
}

// React uses a message channel to flush work after each interaction in the browser.
class TaskChannel {
  port1 = { onmessage: () => undefined };
  port2 = { postMessage: () => setImmediate(() => this.port1.onmessage()) };
}

let editor: Bundle;
beforeAll(() => {
  Object.assign(window, {
    ResizeObserver: IntersectionObserver,
    matchMedia: () => ({
      matches: false,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  });
  document.queryCommandSupported = () => false;
  // The editor scrolls to the selection, which has no position in jsdom.
  Range.prototype.getBoundingClientRect = () =>
    document.body.getBoundingClientRect();
  // Deleting a letter asks the page for the next one, which jsdom does not know.
  Object.assign(Selection.prototype, { modify: () => undefined });
  editor = loadEditor();
  Object.assign(window, {
    MessageChannel: TaskChannel,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
}, 60000);

const quiz =
  ':::quiz\n```json\n{"title":"Lake","cmi5QuizId":"quiz","questions":[],"passingScore":80,"completionRequired":"passed","moveOnCriteria":"completed-and-passed"}\n```\n:::';
const download =
  ':::download\n```json\n{"files":[{"name":"Worksheet","path":"worksheet.pdf","type":"application/pdf"}]}\n```\n:::';
const tabs = (body: string) =>
  `::::tabs\n:::tabContent{title="Visit"}\n${body}\n:::\n::::`;
const tip = ':::tip{title="Note"}\nLake\n:::';
const quote = '::::quotes\n:::quoteContent{author="Alex"}\nLake\n:::\n::::';

let ref: React.RefObject<Editor.MDXEditorMethods>;
let container: HTMLElement;
let unmount: () => Promise<void>;

/** Opens a slide with the markdown in the real editor. */
async function open(markdown: string) {
  container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  ref = editor.createRef<Editor.MDXEditorMethods>();
  await editor.act(async () => root.render(editor.slide(ref)));
  await editor.act(async () => ref.current?.setMarkdown(markdown));
  // A block loads its form from the content over a few renders.
  for (let tick = 0; tick < 5; tick++) {
    await editor.act(() => new Promise((resolve) => setImmediate(resolve)));
  }
  unmount = async () => {
    await editor.act(async () => root.unmount());
    container.remove();
  };
}

afterEach(async () => {
  await unmount();
});

/** The root editor of the slide, which a capture covers. */
function slideEditor() {
  const element = container.querySelector('[contenteditable=true]');
  const instance = element && editor.getNearestEditorFromDOMNode(element);
  if (!instance) throw new Error('Missing slide editor');
  return instance;
}

/** Types into a form field without leaving it. */
async function type(testId: string, value: string) {
  const input = screen.getByTestId(testId);
  await editor.act(async () => {
    input.focus();
    fireEvent.change(input, { target: { value } });
  });
}

/** The nested editor with the label, as the author reaches it. */
function nestedEditor(label: string) {
  // Some blocks draw their editors in a layer outside the slide.
  const element = document.querySelector(`[aria-label="${label}"]`);
  const nested = element && editor.getNearestEditorFromDOMNode(element);
  if (!nested) throw new Error(`Missing nested editor ${label}`);
  return nested;
}

/** Types at the end of a nested editor's text without leaving it. */
async function typeInNested(label: string, text: string) {
  const nested = nestedEditor(label);
  await editor.act(async () => {
    nested.update(
      () => {
        const last = editor.$getRoot().getLastChild();
        if (!editor.$isElementNode(last)) throw new Error('Missing paragraph');
        last.append(editor.$createTextNode(text));
      },
      { discrete: true },
    );
  });
}

/** The nested editor that shows the text, for editors without a label. */
function nestedEditorWithText(text: string) {
  const element = Array.from(
    container.querySelectorAll('[contenteditable=true]'),
  ).find((candidate) => candidate.textContent === text);
  const nested = element && editor.getNearestEditorFromDOMNode(element);
  if (!nested || nested === slideEditor()) {
    throw new Error(`Missing nested editor with ${text}`);
  }
  return nested;
}

/** Types at the end of the tab's text without leaving it. */
const typeInTab = (text: string) => typeInNested('Visit tab content', text);

/** Waits as the author would, so that the timers of the forms run. */
const wait = (ms: number) =>
  editor.act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/**
 * Captures the slide as the editor would, outside React's act, which only
 * lets the forms render until the capture has ended.
 */
async function capture() {
  const captured = editor.captureFields(slideEditor());
  const ended = captured.then(
    () => undefined,
    () => undefined,
  );
  await editor.act(() => ended);
  return captured;
}

it('captures a quiz title typed without blur before its timer', async () => {
  await open(quiz);
  await type('field-title', 'Mountain');

  // The form has not saved yet, but its raw values are visible.
  expect(ref.current?.getMarkdown()).toMatch(/"title": ?"Lake"/);
  expect(editor.getFieldDrafts(slideEditor())).toEqual([
    expect.objectContaining({
      values: expect.objectContaining({ title: 'Mountain' }),
    }),
  ]);

  await capture();
  expect(ref.current?.getMarkdown()).toMatch(/"title": ?"Mountain"/);
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('captures a renamed download file typed without blur', async () => {
  await open(download);
  await type('field-files[0].name', 'Map');

  expect(ref.current?.getMarkdown()).toMatch(/"name": ?"Worksheet"/);
  await capture();
  expect(ref.current?.getMarkdown()).toMatch(/"name": ?"Map"/);
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('captures text typed in a nested editor that still has focus', async () => {
  await open(tabs('Lake'));
  await typeInTab(' shore');

  expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
  expect(editor.getFieldDrafts(slideEditor())).toHaveLength(1);
  await capture();
  expect(ref.current?.getMarkdown()).toContain('Lake shore');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('captures a quiz inside a tab through the tab into the slide', async () => {
  await open(tabs(quiz));
  await type('field-title', 'Mountain');

  expect(ref.current?.getMarkdown()).toMatch(/"title": ?"Lake"/);
  await capture();
  expect(ref.current?.getMarkdown()).toMatch(/"title": ?"Mountain"/);
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('keeps the draft and gives the reason when the block was removed', async () => {
  await open(quiz);
  await type('field-title', 'Mountain');
  const lexical = slideEditor();
  await editor.act(async () => {
    lexical.update(() => editor.$getRoot().clear(), { discrete: true });
  });

  await expect(capture()).rejects.toThrow(
    'The field closed before its change was saved.',
  );
  expect(editor.getFieldDrafts(lexical)).toEqual([
    expect.objectContaining({
      values: expect.objectContaining({ title: 'Mountain' }),
    }),
  ]);
});

it('rejects a capture when the block is removed while it settles', async () => {
  await open(quiz);
  await type('field-title', 'Mountain');
  const lexical = slideEditor();

  const captured = editor.captureFields(lexical);
  const ended = captured.then(
    () => undefined,
    () => undefined,
  );
  await editor.act(async () => {
    lexical.update(() => editor.$getRoot().clear(), { discrete: true });
    await ended;
  });

  await expect(captured).rejects.toThrow(
    'The block was removed before its change was saved.',
  );
  expect(editor.getFieldDrafts(lexical)).toEqual([
    expect.objectContaining({
      values: expect.objectContaining({ title: 'Mountain' }),
    }),
  ]);
});

it('keeps nothing of saved slides when the content is replaced', async () => {
  await open(quiz);
  const lexical = slideEditor();
  const slide = ref.current;
  for (const title of ['Mountain', 'River', 'Sea']) {
    await type('field-title', title);
    await wait(600);
    expect(slide?.getMarkdown()).toContain(title);
    await editor.act(async () => slide?.setMarkdown(quiz));
    await wait(0);
  }

  expect(editor.getFieldDrafts(lexical)).toEqual([]);
});

describe('a form after Undo and Redo', () => {
  const activity = (name: string, content: object) =>
    `:::${name}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`;
  const question = (text: string) => ({
    title: text,
    question: text,
    type: 'freeResponse',
    typeAttributes: { correctAnswer: 'yes', note: 'kept' },
  });
  const questions = (...texts: string[]) => ({
    title: 'Lake',
    cmi5QuizId: 'quiz',
    questions: texts.map(question),
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'passed',
    extra: { keep: 'me' },
  });
  const press = async (command: 'UNDO_COMMAND' | 'REDO_COMMAND') => {
    await editor.act(async () => {
      slideEditor().dispatchCommand(editor[command], undefined);
    });
    await wait(20);
  };
  const field = (testId: string) =>
    screen.getByTestId<HTMLInputElement>(testId).value;
  /** The content that the block holds in the slide. */
  const stored = () =>
    JSON.parse(
      /```json\n([\s\S]*?)\n```/.exec(ref.current?.getMarkdown() ?? '')?.[1] ??
        '',
    );

  it.each([
    ['quiz', questions('Is it deep?')],
    ['ctf', questions('Is it deep?')],
    [
      'codeRunner',
      { title: 'Lake', description: 'Old', moveOnCriteria: 'passed' },
    ],
  ])('shows the undone title of a %s and keeps it', async (name, content) => {
    await open(activity(name, content));
    await type('field-title', 'Mountain');
    await wait(600);
    expect(stored().title).toBe('Mountain');

    await press('UNDO_COMMAND');
    expect(field('field-title')).toBe('Lake');
    expect(stored().title).toBe('Lake');

    await press('REDO_COMMAND');
    expect(field('field-title')).toBe('Mountain');
    await press('UNDO_COMMAND');

    // The next save writes the whole form.
    const other = name === 'codeRunner' ? 'description' : 'passingScore';
    await type(`field-${other}`, '70');
    await wait(600);
    expect(String(stored()[other])).toBe('70');
    expect(stored().title).toBe('Lake');
    expect(stored().extra).toEqual(Reflect.get(content, 'extra'));
  });

  it('shows the undone name of a download file and keeps it', async () => {
    await open(
      activity('download', {
        files: ['One', 'Two'].map((name) => ({ name, path: name, type: '' })),
      }),
    );
    await type('field-files[0].name', 'Map');
    await wait(1100);
    await press('UNDO_COMMAND');
    expect(field('field-files[0].name')).toBe('One');
    await type('field-files[1].name', 'Plan');
    await wait(1100);
    const names = stored().files.map((file: { name: string }) => file.name);
    expect(names).toEqual(['One', 'Plan']);
  });

  it('takes back text that was not saved yet, and nothing older', async () => {
    await open(activity('quiz', questions('Is it deep?')));
    await type('field-title', 'Mountain');
    await wait(600);
    await type('field-title', 'River');
    await press('UNDO_COMMAND');
    expect(field('field-title')).toBe('Mountain');
    await wait(600);
    expect(stored().title).toBe('Mountain');

    await press('UNDO_COMMAND');
    expect(field('field-title')).toBe('Lake');
    await press('REDO_COMMAND');
    await press('REDO_COMMAND');
    expect(field('field-title')).toBe('River');
    expect(stored().title).toBe('River');
  });

  it('keeps text that was not saved yet when Redo is pressed', async () => {
    await open(activity('quiz', questions('Is it deep?')));
    await type('field-title', 'Mountain');
    await wait(600);
    await press('UNDO_COMMAND');
    await type('field-title', 'River');
    await press('REDO_COMMAND');
    await wait(600);
    expect(field('field-title')).toBe('River');
    expect(stored().title).toBe('River');
  });

  it('writes nothing by itself, so that Redo stays possible', async () => {
    const content = questions('Is it deep?');
    // The form shows this answer as True without writing it.
    content.questions[0].type = 'trueFalse';
    content.questions[0].typeAttributes.correctAnswer = 'true';
    await open(activity('quiz', content));
    await type('field-title', 'Mountain');
    await wait(600);
    await press('UNDO_COMMAND');
    const undone = ref.current?.getMarkdown();
    await editor.act(async () => {
      fireEvent.blur(screen.getByTestId('field-title'));
    });
    await wait(600);
    expect(ref.current?.getMarkdown()).toBe(undone);
    await press('REDO_COMMAND');
    expect(stored().title).toBe('Mountain');
  });

  it.each([0, 600])(
    'replaces a score out of range and lets the slide save after %s ms',
    async (ms) => {
      await open(quiz);
      await type('field-passingScore', '101');
      await wait(ms);
      await press('UNDO_COMMAND');
      expect(field('field-passingScore')).toBe('80');
      expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
      await capture();
    },
  );

  it.each([0, 600])(
    'leaves a quiz saved as a paragraph as it was after %s ms',
    async (ms) => {
      const content = {
        ...questions(),
        questions: [{ ...question('Deep?'), cmi5QuestionId: 'my-own-id' }],
      };
      await open(`:::quiz\n${JSON.stringify(content)}\n:::`);
      const before = ref.current?.getMarkdown();
      expect(before).toContain('my-own-id');
      expect(before).not.toContain('```');
      await type('field-passingScore', '101');
      await wait(ms);
      await press('UNDO_COMMAND');
      expect(field('field-passingScore')).toBe('80');
      expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
      await capture();
      expect(ref.current?.getMarkdown()).toBe(before);
    },
  );

  /** Closes the form of the block and opens a new one. */
  const reopen = {
    Preview: async () => {
      await editor.act(async () => editor.setPreview(true));
      await wait(20);
      expect(screen.queryByTestId('field-title')).toBeNull();
      await editor.act(async () => editor.setPreview(false));
      await wait(20);
    },
    'an undone deletion': async () => {
      const slide = slideEditor();
      await editor.act(async () => {
        slide.update(() => editor.$getRoot().getFirstChild()?.remove(), {
          discrete: true,
          tag: 'history-push',
        });
      });
      expect(screen.queryByTestId('field-title')).toBeNull();
      await press('UNDO_COMMAND');
      await wait(20);
    },
  };
  const ways = ['Preview', 'an undone deletion'] as const;

  it.each(ways)(
    'replaces a score out of range after %s opened a new form',
    async (way) => {
      await open(quiz);
      const before = ref.current?.getMarkdown();
      await type('field-passingScore', '101');
      await wait(600);
      await reopen[way]();
      expect(editor.getFieldDrafts(slideEditor())).toHaveLength(1);
      await press('UNDO_COMMAND');
      expect(field('field-passingScore')).toBe('80');
      expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
      await capture();
      expect(ref.current?.getMarkdown()).toBe(before);
    },
  );

  it.each(ways)(
    'keeps a title that was never saved after %s opened a new form',
    async (way) => {
      await open(quiz);
      await type('field-passingScore', '101');
      await wait(600);
      await type('field-title', 'River');
      await reopen[way]();
      await press('UNDO_COMMAND');
      expect(editor.getFieldDrafts(slideEditor())).toEqual([
        expect.objectContaining({
          values: expect.objectContaining({ title: 'River' }),
        }),
      ]);
    },
  );

  it.each(['left open', 'opened again'])(
    'keeps a refused score in a form %s when Undo takes back the width',
    async (form) => {
      await open(quiz);
      await type('field-passingScore', '101');
      await wait(600);
      if (form === 'opened again') {
        await reopen.Preview();
        await editor.act(async () => {
          fireEvent.click(
            screen.getByRole('button', { name: 'Quiz settings' }),
          );
        });
      }
      for (const name of ['Block Appearance', 'S', 'Apply']) {
        await editor.act(async () => {
          fireEvent.click(screen.getByRole('button', { name }));
        });
      }
      await wait(20);
      expect(ref.current?.getMarkdown()).toContain('contentWidth="small"');

      const shown = field('field-passingScore');
      expect(shown).toBe(form === 'left open' ? '101' : '80');
      await press('UNDO_COMMAND');
      expect(ref.current?.getMarkdown()).not.toContain('contentWidth');
      expect(field('field-passingScore')).toBe(shown);
      expect(editor.getFieldDrafts(slideEditor())).toEqual([
        expect.objectContaining({
          values: expect.objectContaining({ passingScore: 101 }),
        }),
      ]);
      await press('UNDO_COMMAND');
      expect(field('field-passingScore')).toBe('80');
      expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
    },
  );

  /** Writes waiting text as Save Files and a switch of view do. */
  const flush = async () => {
    let markdown: string | undefined;
    await editor.act(async () => {
      editor.flushPendingFields(slideEditor());
      markdown = ref.current?.getMarkdown();
    });
    await wait(20);
    return markdown;
  };

  it.each([
    ['at the top of the slide', (text: string) => text],
    ['in a tab', tabs],
  ])('stays undone when a save writes a quiz %s at once', async (_, place) => {
    await open(place(activity('quiz', questions('Is it deep?'))));
    // Undo in a tab belongs to the editor of the tab.
    const undo = async () => {
      const owner = editor.getNearestEditorFromDOMNode(
        screen.getByTestId('field-title').closest('[contenteditable=true]'),
      );
      await editor.act(async () => {
        owner?.dispatchCommand(editor.UNDO_COMMAND, undefined);
      });
      await wait(20);
    };
    await type('field-title', 'Mountain');
    expect(await flush()).toMatch(/"title": ?"Mountain"/);
    await undo();
    expect(field('field-title')).toBe('Lake');
    expect(await flush()).toMatch(/"title": ?"Lake"/);

    // The text typed last is written, and the undone title stays away.
    await type('field-passingScore', '70');
    const saved = await flush();
    expect(saved).toMatch(/"passingScore": ?70/);
    expect(saved).toMatch(/"title": ?"Lake"/);
    await wait(600);
    expect(ref.current?.getMarkdown()).toBe(saved);
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('keeps Redo possible when a save follows Undo', async () => {
    await open(activity('quiz', questions('Is it deep?')));
    await type('field-title', 'Mountain');
    await press('UNDO_COMMAND');
    expect(await flush()).toMatch(/"title": ?"Lake"/);
    await press('REDO_COMMAND');
    expect(field('field-title')).toBe('Mountain');
    expect(await flush()).toMatch(/"title": ?"Mountain"/);
  });

  it.each([
    [0, 'left open'],
    [600, 'left open'],
    [0, 'opened again'],
    [600, 'opened again'],
  ])(
    'replaces a refused score that a save tried after %s ms in a form %s',
    async (ms, form) => {
      await open(quiz);
      const before = ref.current?.getMarkdown();
      await type('field-passingScore', '101');
      await wait(ms);
      expect(await flush()).toMatch(/"passingScore": ?80/);
      expect(editor.getFieldDrafts(slideEditor())).toHaveLength(1);
      if (form === 'opened again') await reopen.Preview();
      await press('UNDO_COMMAND');
      expect(field('field-passingScore')).toBe('80');
      expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
      await flush();
      await capture();
      await press('UNDO_COMMAND');
      expect(ref.current?.getMarkdown()).toBe(before);
    },
  );

  it('keeps waiting text when another change has the tag of Undo', async () => {
    await open(activity('quiz', questions('Is it deep?')));
    await type('field-title', 'Mountain');
    const slide = slideEditor();
    await editor.act(async () => {
      // Clearing an animation changes the block with this tag.
      slide.update(
        () => {
          const [node] = editor.$getRoot().getChildren();
          if (!editor.$isDirectiveNode(node)) throw new Error('Missing quiz');
          node.setMdastNode({
            ...node.getMdastNode(),
            attributes: { class: 'plain' },
          });
        },
        { discrete: true, tag: 'historic' },
      );
    });
    expect(field('field-title')).toBe('Mountain');
    await wait(600);
    expect(field('field-title')).toBe('Mountain');
    expect(stored().title).toBe('Mountain');
    expect(ref.current?.getMarkdown()).toContain('plain');
  });

  it('keeps the cursor in the question, so that Undo works again', async () => {
    await open(activity('quiz', questions('Is it deep?')));
    const name = 'field-questions[0].question';
    await type(name, 'Is it cold?');
    await wait(600);
    await type(name, 'Is it wide?');
    await wait(600);
    await press('UNDO_COMMAND');
    expect(field(name)).toBe('Is it cold?');
    expect(document.activeElement).toBe(screen.getByTestId(name));
  });

  it('loads the form again after content that could not be read', async () => {
    await open(activity('quiz', questions('Is it deep?')));
    await type('field-title', 'Mountain');
    await wait(600);
    const slide = slideEditor();
    await editor.act(async () => {
      slide.update(
        () => {
          const [node] = editor.$getRoot().getChildren();
          if (!editor.$isDirectiveNode(node)) throw new Error('Missing quiz');
          node.setMdastNode({
            type: 'containerDirective',
            name: 'quiz',
            children: [{ type: 'code', lang: 'json', value: '{' }],
          });
        },
        { discrete: true, tag: 'history-push' },
      );
    });
    expect(screen.queryByTestId('field-title')).toBeNull();
    await press('UNDO_COMMAND');
    expect(field('field-title')).toBe('Mountain');
    await press('UNDO_COMMAND');
    expect(field('field-title')).toBe('Lake');
  });
});

describe('a passing score out of range', () => {
  const pendingScore = [
    expect.objectContaining({
      values: expect.objectContaining({ passingScore: 101 }),
      error: 'There is a maximum value of 100',
    }),
  ];

  it('stays a draft with its reason when captured at once', async () => {
    await open(quiz);
    await type('field-passingScore', '101');

    await expect(capture()).rejects.toThrow('There is a maximum value of 100');
    expect(ref.current?.getMarkdown()).toMatch(/"passingScore": ?80/);
    expect(editor.getFieldDrafts(slideEditor())).toEqual(pendingScore);
  });

  it('stays a draft with its reason after the form saved', async () => {
    await open(quiz);
    await type('field-passingScore', '101');
    await wait(600);

    // The autosave kept the accepted score in the block.
    expect(ref.current?.getMarkdown()).toMatch(/"passingScore": ?80/);
    expect(editor.getFieldDrafts(slideEditor())).toEqual(pendingScore);
    await expect(capture()).rejects.toThrow('There is a maximum value of 100');
    expect(editor.getFieldDrafts(slideEditor())).toEqual(pendingScore);
  });

  it('is captured once the author puts it back in range', async () => {
    await open(quiz);
    await type('field-passingScore', '101');
    await wait(600);
    await type('field-passingScore', '90');

    await capture();
    expect(ref.current?.getMarkdown()).toMatch(/"passingScore": ?90/);
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });
});

it('keeps every paragraph of a quote author that holds one', async () => {
  await open(quote);
  const author = nestedEditor('Author Name');
  await editor.act(async () => {
    author.update(
      () => {
        const paragraph = editor.$createParagraphNode();
        paragraph.append(editor.$createTextNode('Jones'));
        editor.$getRoot().append(paragraph);
      },
      { discrete: true },
    );
  });

  await expect(capture()).rejects.toThrow(
    'This field holds one paragraph, so the later paragraphs were not saved.',
  );
  expect(ref.current?.getMarkdown()).not.toContain('Jones');
  const [draft] = editor.getFieldDrafts(slideEditor());
  expect(JSON.stringify(draft?.values)).toMatch(/Alex.*Jones/);
});

it('captures the content of a tip that still has focus', async () => {
  await open(tip);
  await typeInNested('Admonition Content', ' shore');

  expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
  expect(editor.getFieldDrafts(slideEditor())).toHaveLength(1);
  await capture();
  expect(ref.current?.getMarkdown()).toContain('Lake shore');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('captures the title of a tip that still has focus', async () => {
  await open(tip);
  await typeInNested('Admonition Title', ' well');

  expect(ref.current?.getMarkdown()).not.toContain('Note well');
  await capture();
  expect(ref.current?.getMarkdown()).toContain('title="Note well"');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('captures the text over an image that still has focus', async () => {
  // The image draws the layer that its text is placed in.
  const layer = document.body.appendChild(document.createElement('div'));
  layer.id = 'image-labels-pic';
  try {
    await open(':::imageText{imageId="pic" x="0" y="0"}\nLake\n:::');
    await wait(100);
    await typeInNested('Image text overlay', ' shore');

    expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
    await capture();
    expect(ref.current?.getMarkdown()).toContain('Lake shore');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  } finally {
    layer.remove();
  }
});

describe('the other blocks with a field of their own', () => {
  it('captures a footnote definition that still has focus', async () => {
    await open('Look[^1]\n\n[^1]: Lake');
    const definition = nestedEditor('Footnote 1 definition');
    // The definition's text sits in a paragraph nested in the editor's own.
    await editor.act(async () => {
      definition.update(
        () => {
          const last = editor.$getRoot().getLastDescendant();
          if (!editor.$isTextNode(last)) throw new Error('Missing text');
          last.setTextContent(`${last.getTextContent()} shore`);
        },
        { discrete: true },
      );
    });

    expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
    await capture();
    expect(ref.current?.getMarkdown()).toContain('[^1]: Lake shore');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('captures text with an effect that still has focus', async () => {
    await open('Look :fx[Lake]{type="underline"} here');
    await typeInNested('Text effect content', ' shore');

    expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
    await capture();
    expect(ref.current?.getMarkdown()).toContain(':fx[Lake shore]');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('captures animated text that still has focus', async () => {
    await open('Look :anim[Lake]{id="wave"} here');
    await typeInNested('Animated text content', ' shore');

    expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
    await capture();
    expect(ref.current?.getMarkdown()).toContain(':anim[Lake shore]');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('captures the content of a layout box that still has focus', async () => {
    await open(':::layout\nLake\n:::');
    const box = nestedEditorWithText('Lake');
    await editor.act(async () => {
      box.update(
        () => {
          const last = editor.$getRoot().getLastChild();
          if (!editor.$isElementNode(last))
            throw new Error('Missing paragraph');
          last.append(editor.$createTextNode(' shore'));
        },
        { discrete: true },
      );
    });

    expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
    await capture();
    expect(ref.current?.getMarkdown()).toContain('Lake shore');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });
});

/** Adds a footnote reference to a nested editor, which no title can hold. */
async function insertFootnoteReference(label: string) {
  const nested = nestedEditor(label);
  await editor.act(async () => {
    nested.update(
      () => {
        const last = editor.$getRoot().getLastChild();
        if (!editor.$isElementNode(last)) throw new Error('Missing paragraph');
        last.append(
          new editor.FootnoteReferenceNode(
            { type: 'footnoteReference', identifier: '1', label: '1' },
            '1',
          ),
        );
      },
      { discrete: true },
    );
  });
}

it('rejects a tip title that its block cannot save and keeps the draft', async () => {
  await open(tip);
  await insertFootnoteReference('Admonition Title');

  // The title's serializer has no Markdown form for a footnote reference.
  await expect(capture()).rejects.toThrow(
    /^Could not save changes\. .*footnoteReference/,
  );
  expect(ref.current?.getMarkdown()).toContain('title="Note"');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([
    expect.objectContaining({
      key: expect.stringMatching(/:title$/),
      error: expect.stringMatching(/^Could not save changes\./),
    }),
  ]);
});

it('captures two pending fields of one block together', async () => {
  await open(tip);
  await typeInNested('Admonition Title', ' well');
  await typeInNested('Admonition Content', ' shore');
  expect(editor.getFieldDrafts(slideEditor())).toHaveLength(2);

  await capture();
  const markdown = ref.current?.getMarkdown();
  expect(markdown).toContain('title="Note well"');
  expect(markdown).toContain('Lake shore');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

it('rejects a quote author that its block cannot save and keeps the draft', async () => {
  await open(quote);
  await insertFootnoteReference('Author Name');

  // The author's serializer has no Markdown form for a footnote reference.
  await expect(capture()).rejects.toThrow(
    /^Could not save changes\. .*footnoteReference/,
  );
  expect(ref.current?.getMarkdown()).toContain('author="Alex"');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([
    expect.objectContaining({
      error: expect.stringMatching(/^Could not save changes\./),
    }),
  ]);
});

it('captures a table cell that still has focus', async () => {
  await open('| Name | Kind |\n| --- | --- |\n| Lake | water |');
  const cell = nestedEditorWithText('Lake');
  await editor.act(async () => {
    cell.update(
      () => {
        const last = editor.$getRoot().getLastChild();
        if (!editor.$isElementNode(last)) throw new Error('Missing paragraph');
        last.append(editor.$createTextNode(' shore'));
      },
      { discrete: true },
    );
  });
  expect(editor.getFieldDrafts(slideEditor())).toHaveLength(1);

  expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
  await capture();
  expect(ref.current?.getMarkdown()).toContain('Lake shore');
  expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
});

describe('a draft whose form closed when the slide changed', () => {
  /** Types a quiz title, then puts a tip on the same root. */
  async function leaveQuiz() {
    await open(quiz);
    await type('field-title', 'Mountain');
    await editor.act(async () => ref.current?.setMarkdown(tip));
    const [draft] = editor.getFieldDrafts(slideEditor());
    return draft;
  }

  it('blocks every capture of the root until it is taken', async () => {
    const draft = await leaveQuiz();
    expect(draft.values).toEqual(
      expect.objectContaining({ title: 'Mountain' }),
    );

    await expect(capture()).rejects.toThrow('The field closed');
    await expect(capture()).rejects.toThrow('The field closed');
    expect(editor.takeFieldDrafts(slideEditor(), [draft.key])).toEqual([
      expect.objectContaining({
        key: draft.key,
        values: expect.objectContaining({ title: 'Mountain' }),
      }),
    ]);

    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
    await expect(capture()).resolves.toBeUndefined();
  });

  it('is not taken while its form is still open', async () => {
    await open(quiz);
    await type('field-title', 'Mountain');
    const [draft] = editor.getFieldDrafts(slideEditor());

    expect(editor.takeFieldDrafts(slideEditor(), [draft.key])).toEqual([]);
    expect(editor.getFieldDrafts(slideEditor())).toEqual([draft]);
    await capture();
    expect(ref.current?.getMarkdown()).toContain('"title": "Mountain"');
  });
});

describe('the question before the page closes', () => {
  let closeGuard: () => Promise<void>;
  /** Opens a tip and guards the page as the toolbar of the slide does. */
  async function openGuarded() {
    await open(tip);
    const root = editor.createRoot(document.createElement('div'));
    const lexical = slideEditor();
    await editor.act(async () => root.render(editor.guard(lexical)));
    closeGuard = () => editor.act(async () => root.unmount());
  }
  afterEach(() => closeGuard());

  const asks = () =>
    !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  /** Adds a paragraph, which a title of one line does not accept. */
  const pressEnterInTitle = () =>
    editor.act(async () => {
      nestedEditor('Admonition Title').update(
        () => {
          editor.$getRoot().append(editor.$createParagraphNode());
        },
        { discrete: true },
      );
    });

  it('ends once a title that was not accepted has closed', async () => {
    await openGuarded();
    expect(asks()).toBe(false);
    await pressEnterInTitle();
    await expect(capture()).rejects.toThrow('holds one paragraph');
    expect(asks()).toBe(true);

    await editor.act(async () => ref.current?.setMarkdown('Next slide'));
    expect(asks()).toBe(false);
  });

  it('returns when the author edits the title of the next tip', async () => {
    await openGuarded();
    await pressEnterInTitle();
    const next = tip.replace('Note', 'Map');
    await editor.act(async () => ref.current?.setMarkdown(next));
    expect(asks()).toBe(false);

    await typeInNested('Admonition Title', ' two');
    expect(asks()).toBe(true);
  });
});

describe('an image label', () => {
  // The image draws the layer that its labels are placed in, and the label's
  // editors stay mounted while it is closed.
  let layer: HTMLElement;
  beforeEach(async () => {
    layer = document.body.appendChild(document.createElement('div'));
    layer.id = 'image-labels-pic';
    await open(
      ':::imageLabel{title="Step" imageId="pic" x="0" y="0"}\nLake\n:::',
    );
    await wait(100);
  });
  afterEach(() => layer.remove());

  it('captures a title that still has focus', async () => {
    await typeInNested('Image label title', ' two');

    expect(ref.current?.getMarkdown()).not.toContain('Step two');
    await capture();
    expect(ref.current?.getMarkdown()).toContain('title="Step two"');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('captures content that still has focus', async () => {
    await typeInNested('Step label content', ' shore');

    expect(ref.current?.getMarkdown()).not.toContain('Lake shore');
    await capture();
    expect(ref.current?.getMarkdown()).toContain('Lake shore');
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });
});

describe('a scenario form when its type changes', () => {
  const select = (name: string) =>
    editor.act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `Select ${name}` }));
    });
  const expectField = (name: string, value: string) =>
    expect(screen.getByTestId(`field-${name}`)).toHaveProperty('value', value);

  beforeEach(async () => {
    await open(
      ':::scenario\n```json\n{"uuid":"","name":"Range","moveOnCriteria":"completed","promptClass":true,"defaultClassId":"class-a"}\n```\n:::',
    );
    expectField('defaultClassId', 'class-a');
  });

  it('gets its own data back from a team exercise', async () => {
    await select('Team Exercise');
    await wait(600);
    expect(ref.current?.getMarkdown()).toContain(':::consoles');
    expect(ref.current?.getMarkdown()).not.toContain('class-a');

    // The saved team exercise has no class, so the form no longer has one.
    await select('Class Deployment');
    expectField('defaultClassId', '');
  });

  /** Types a letter between the timer's save and the render that follows it. */
  const typeDuringSave = () =>
    editor.act(async () => {
      // React holds its render until this callback ends, but the timer runs.
      while (!ref.current?.getMarkdown().includes(':::consoles')) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      fireEvent.change(screen.getByTestId('field-name'), {
        target: { value: 'Range 2' },
      });
    });

  it('loses the class although a letter lands before the save is rendered', async () => {
    await select('Team Exercise');
    await typeDuringSave();
    expectField('name', 'Range 2');
    await wait(600);
    expect(ref.current?.getMarkdown()).toContain('"name": "Range 2"');

    await select('Class Deployment');
    expectField('defaultClassId', '');
    expectField('name', 'Range 2');
  });

  it('loses the class although the next type is chosen before the letter is saved', async () => {
    await select('Team Exercise');
    await typeDuringSave();

    await select('Class Deployment');
    expectField('defaultClassId', '');
    expectField('name', 'Range 2');
    await wait(600);
    expect(ref.current?.getMarkdown()).toContain('"name": "Range 2"');
    expect(ref.current?.getMarkdown()).not.toContain('class-a');
  });

  it('keeps the class while it is an individual training', async () => {
    await select('Individual Training');
    await wait(600);
    expect(ref.current?.getMarkdown()).not.toContain('class-a');

    // Both types are the same kind of block, so nothing reloads the form.
    await select('Class Deployment');
    expectField('defaultClassId', 'class-a');
  });

  it('keeps the class settings that the file of a team exercise already holds', async () => {
    await editor.act(async () =>
      ref.current?.setMarkdown(
        ':::consoles\n```json\n{"uuid":"","name":"Range","moveOnCriteria":"completed","promptClassId":true,"defaultClassId":"class-b"}\n```\n:::',
      ),
    );
    await wait(0);

    await select('Class Deployment');
    expectField('defaultClassId', 'class-b');
    await wait(600);
    expect(ref.current?.getMarkdown()).toContain(':::scenario');
    expect(ref.current?.getMarkdown()).toContain('"promptClassId": true');
    expect(ref.current?.getMarkdown()).toContain('"defaultClassId": "class-b"');
  });
});

describe('a field of each block on the slide', () => {
  // The images draw the layer that their texts and labels are placed in.
  let layer: HTMLElement;
  beforeEach(() => {
    layer = document.body.appendChild(document.createElement('div'));
    layer.id = 'image-labels-pic';
  });
  afterEach(() => layer.remove());

  const element = (label: string) => {
    const found = Array.from(
      document.querySelectorAll<HTMLElement>('[contenteditable=true]'),
    ).filter(
      (field) =>
        field.getAttribute('aria-label') === label ||
        (!field.hasAttribute('aria-label') && field.textContent === label),
    );
    const [field] = found.slice(-1);
    if (!field) throw new Error(`Missing field ${label}`);
    return field;
  };
  const focus = (field: HTMLElement) =>
    editor.act(async () => {
      field.focus();
      editor
        .getNearestEditorFromDOMNode(field)
        ?.update(() => editor.$getRoot().getFirstDescendant()?.selectEnd(), {
          discrete: true,
        });
    });
  const slide = () => slideEditor().getRootElement() ?? container;
  /** Types at the end of the field, and goes back to the slide. */
  const typeAndLeave = async (label: string, text: string) => {
    await focus(element(label));
    await editor.act(async () => {
      editor.getNearestEditorFromDOMNode(element(label))?.update(
        () => {
          const last = editor.$getRoot().getLastDescendant();
          if (!editor.$isTextNode(last)) throw new Error('Missing text');
          last.setTextContent(`${last.getTextContent()}${text}`);
        },
        { discrete: true },
      );
    });
    await focus(slide());
  };
  /** Counts the presses on the slide until its file holds the text. */
  const pressUntil = async (
    command: Lexical.LexicalCommand<void>,
    file: string | undefined,
  ) => {
    for (let count = 1; count <= 12; count++) {
      await editor.act(async () => {
        slideEditor().dispatchCommand(command, undefined);
      });
      if (ref.current?.getMarkdown() === file) return count;
    }
    return undefined;
  };

  it.each([
    ['callout title', ':::tip{title="Lake"}\nWater\n:::', 'Admonition Title'],
    ['callout', ':::tip{title="Note"}\nLake\n:::', 'Admonition Content'],
    [
      'accordion',
      '::::accordion\n:::accordionContent{title="Visit"}\nLake\n:::\n::::',
      'Visit content',
    ],
    [
      'grid',
      '::::gridContainer\n:::grid\nLake\n:::\n::::',
      'Grid cell 1 content',
    ],
    [
      'quotes',
      '::::quotes{preset="1"}\n:::quoteContent{author="Alex"}\nLake\n:::\n::::',
      'Quote 1, content',
    ],
    [
      'statements',
      '::::statements{preset="1"}\n:::statement\nLake\n:::\n::::',
      'Statement 1 content',
    ],
    [
      'steps',
      '::::steps\n:::stepContent{title="Visit"}\nLake\n:::\n::::',
      'Visit step content',
    ],
    ['tabs', tabs('Lake'), 'Visit tab content'],
    ['footnote', 'Look[^1]\n\n\n\n\n\n[^1]: Lake', 'Footnote 1 definition'],
    ['effect', 'Look :fx[Lake]{type="underline"} here', 'Text effect content'],
    ['animated text', 'Look :anim[Lake]{#wave} here', 'Animated text content'],
    ['layout box', ':::layout\nLake\n:::', 'Lake'],
    [
      'image text',
      ':::imageText{imageId="pic" x="0" y="0"}\nLake\n:::',
      'Image text overlay',
    ],
    [
      'image label title',
      ':::imageLabel{title="Lake" imageId="pic" x="0" y="0"}\nWater\n:::',
      'Image label title',
    ],
    [
      'image label',
      ':::imageLabel{title="Step" imageId="pic" x="0" y="0"}\nLake\n:::',
      'Step label content',
    ],
  ])('saves the edit of a %s and takes it back', async (_, block, label) => {
    const file = `Intro\n\n${block}`;
    await open(file);
    await wait(100);
    expect(ref.current?.getMarkdown()).toBe(file);

    await typeAndLeave(label, ' shore');
    const edited = file.replace('Lake', 'Lake shore');
    expect(ref.current?.getMarkdown()).toBe(edited);

    await editor.act(async () => {
      slideEditor().dispatchCommand(editor.UNDO_COMMAND, undefined);
    });
    expect(ref.current?.getMarkdown()).toBe(file);
    await editor.act(async () => {
      slideEditor().dispatchCommand(editor.REDO_COMMAND, undefined);
    });
    expect(ref.current?.getMarkdown()).toBe(edited);
  });

  // The editor drops this line break and the alignment of this table.
  const brokenLine = 'Low water\\\nat noon';
  const depths = '| Bay   | Depth |\n| ----- | :---: |\n| North |   4   |';
  const visit = async (field: HTMLElement) => {
    await focus(field);
    await focus(slide());
    await wait(100);
  };

  it.each([
    [
      'the body of a callout',
      `:::tip{title="Note"}\n${brokenLine}\n:::`,
      'Admonition Content',
    ],
    [
      'the title of a callout',
      `:::tip{title="Note"}\n${brokenLine}\n:::`,
      'Admonition Title',
    ],
    ['a tab', tabs(brokenLine), 'Visit tab content'],
    [
      'a callout in a tab',
      `:::::tabs\n::::tabContent{title="Visit"}\n${brokenLine}\n\n:::tip{title="Note"}\n${brokenLine}\n:::\n::::\n:::::`,
      'Admonition Content',
    ],
    [
      'a footnote',
      `Look[^1]\n\n\n\n\n\n[^1]: Low water\\\n    at noon`,
      'Footnote 1 definition',
    ],
    [
      'a callout with a code block',
      `:::tip{title="Note"}\n${brokenLine}\n\n\`\`\`js\nlet a = 1;\n\`\`\`\n:::`,
      'Admonition Content',
    ],
  ])('keeps the spelling when %s is only visited', async (_, block, label) => {
    const file = `Intro\n\n${block}`;
    await open(file);
    await wait(100);
    expect(ref.current?.getMarkdown()).toBe(file);

    await visit(element(label));
    expect(ref.current?.getMarkdown()).toBe(file);
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('takes the alignment of a column that the author changes in a callout', async () => {
    await open(`Intro\n\n:::tip{title="Note"}\n${depths}\n:::`);
    await wait(100);
    const [, column] = screen.getAllByTitle('Column menu');
    await editor.act(async () => {
      fireEvent.click(column);
    });
    await editor.act(async () => {
      fireEvent.click(screen.getByTitle('Align left'));
    });
    await visit(element('Admonition Content'));
    // A column that was centred says that it is on the left.
    expect(ref.current?.getMarkdown()).toContain(
      '<th style="text-align: left">Depth</th>',
    );
    expect(ref.current?.getMarkdown()).not.toContain(':---:');
  });

  it.each([
    ['Admonition Title', 'title="Note shore"'],
    ['Admonition Content', 'Lake shore'],
  ])('takes an edit that moves the focus out of %s', async (label, text) => {
    await open(`Intro\n\n${tip}`);
    await wait(100);
    await focus(element(label));
    // A video that is put in a field takes the focus while it is drawn.
    const stop = nestedEditor(label).registerMutationListener(
      editor.TextNode,
      () => slide().focus(),
      { skipInitialization: true },
    );
    await typeInNested(label, ' shore');
    stop();
    await wait(100);
    expect(ref.current?.getMarkdown()).toContain(text);
    expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
  });

  it('takes back the edit of a visited callout with its first spelling', async () => {
    const file = `Intro\n\n:::tip{title="Note"}\n${brokenLine}\n:::`;
    await open(file);
    await wait(100);
    // The app opens a slide with an empty history and the cursor in it.
    await editor.act(async () => {
      slideEditor().dispatchCommand(editor.CLEAR_HISTORY_COMMAND, undefined);
      slideEditor().update(() => editor.$getRoot().selectStart(), {
        tag: 'skip-dom-selection',
      });
    });
    await visit(element('Admonition Content'));
    await typeAndLeave('Admonition Content', ' shore');
    const edited = file.replace(brokenLine, 'Low water\nat noon shore');
    expect(ref.current?.getMarkdown()).toBe(edited);

    const undone: (string | undefined)[] = [];
    for (let press = 0; press < 5; press++) {
      await editor.act(async () => {
        slideEditor().dispatchCommand(editor.UNDO_COMMAND, undefined);
      });
      undone.push(ref.current?.getMarkdown());
    }
    expect(undone).toEqual([file, file, file, file, file]);
  });

  it.each([
    ['Backspace', false],
    ['Delete', true],
  ])('handles %s in an empty callout', async (key, isKept) => {
    await open('Intro\n\n:::tip{title="Note"}\n:::');
    const field = element('Admonition Content');
    // The page has no layout here, so it cannot work out the visible text.
    Object.assign(field, { innerText: '\n' });
    await focus(field);
    await editor.act(async () => {
      editor
        .getNearestEditorFromDOMNode(field)
        ?.dispatchCommand(
          isKept ? editor.KEY_DELETE_COMMAND : editor.KEY_BACKSPACE_COMMAND,
          new KeyboardEvent('keydown', { key }),
        );
    });
    expect(ref.current?.getMarkdown().includes(':::tip')).toBe(isKept);
  });

  it('keeps a section when Backspace is pressed in it while it is empty', async () => {
    await open(tabs(''));
    const field = element('Visit tab content');
    Object.assign(field, { innerText: '\n' });
    await focus(field);
    await editor.act(async () => {
      editor
        .getNearestEditorFromDOMNode(field)
        ?.dispatchCommand(
          editor.KEY_BACKSPACE_COMMAND,
          new KeyboardEvent('keydown', { key: 'Backspace' }),
        );
    });
    expect(ref.current?.getMarkdown()).toContain('tabContent');
  });

  it('shares the clipboard with the other fields and not with the slide', async () => {
    await open(`${tip}\n\n${tabs('Shore')}\n\n:::layout\nBank\n:::`);
    const names = [
      slide(),
      element('Admonition Content'),
      element('Visit tab content'),
      element('Bank'),
    ].map(
      (field) => editor.getNearestEditorFromDOMNode(field)?._config.namespace,
    );
    expect(names).toEqual([expect.any(String), names[1], names[1], names[1]]);
    expect(names[0]).not.toBe(names[1]);
    // The styles of the app name the fields of the blocks by this class.
    expect(element('Bank').className).toContain('_nestedEditor_1e2ox_961');
  });

  describe('a new photo of a quote', () => {
    // The page loads no pictures, so each one is there at once.
    beforeEach(() => {
      jest
        .spyOn(HTMLImageElement.prototype, 'src', 'set')
        .mockImplementation(function (this: HTMLImageElement, address) {
          this.setAttribute('src', address);
          setImmediate(() => this.onload?.(new Event('load')));
        });
    });
    afterEach(() => jest.restoreAllMocks());

    const quoteOf = (author: string, text: string, photo?: string) =>
      `:::quoteContent{author="${author}"${photo ? ` avatar="./${photo}"` : ''}}\n${text}\n:::`;
    const slideOf = (...content: string[]) =>
      `Intro\n\n::::quotes{preset="1"}\n${content.join('\n\n')}\n::::`;
    const list = 'Quote layout sections';

    /** Opens the slide, picks a photo in the settings and waits until they close. */
    const openAndPick = async (file: string) => {
      await open(file);
      await wait(100);
      expect(ref.current?.getMarkdown()).toBe(file);
      await editor.act(async () =>
        screen.getByRole('button', { name: 'Edit Quotes Layout' }).click(),
      );
      const input = screen
        .getByRole('dialog')
        .querySelector('input[type=file]');
      if (!input) throw new Error('Missing file field');
      const photo = new File(['photo'], 'new.png', { type: 'image/png' });
      await editor.act(async () => {
        fireEvent.change(input, { target: { files: [photo] } });
      });
      await editor.act(async () =>
        screen.getByRole('button', { name: 'Apply' }).click(),
      );
      for (let turn = 0; screen.queryByRole('dialog'); turn++) {
        if (turn === 100) throw new Error('The settings stay open');
        await wait(20);
      }
    };
    const visit = async (label: string) => {
      await focus(element(label));
      await focus(slide());
    };
    const removeFirstQuote = async () => {
      await focus(element(list));
      await editor.act(async () => {
        nestedEditor(list).update(
          () => editor.$getRoot().getFirstChild()?.remove(),
          { discrete: true },
        );
      });
      await focus(slide());
    };

    it.each([
      ['the text', [], 'old.png', 'Quote 1, content'],
      ['the author', [], 'old.png', 'Author Name'],
      ['the list of quotes', [], 'old.png', list],
      [
        'the text of a quote without a photo',
        [],
        undefined,
        'Quote 1, content',
      ],
      ['a paragraph before the quote', ['Lead'], 'old.png', list],
      ['the text after a paragraph', ['Lead'], 'old.png', 'Quote 2, content'],
    ])('stays when the author leaves %s', async (_, lead, photo, label) => {
      const file = slideOf(...lead, quoteOf('Ada', 'Lake', photo));
      const changed = slideOf(...lead, quoteOf('Ada', 'Lake', 'new.png'));
      await openAndPick(file);
      expect(ref.current?.getMarkdown()).toBe(changed);
      await visit(label);
      expect(ref.current?.getMarkdown()).toBe(changed);

      expect(await pressUntil(editor.UNDO_COMMAND, file)).toBeDefined();
      expect(await pressUntil(editor.REDO_COMMAND, changed)).toBeDefined();
    });

    it('is not back in a slide where the author took it back', async () => {
      const file = slideOf(quoteOf('Ada', 'Lake', 'old.png'));
      await openAndPick(file);
      await visit('Quote 1, content');
      expect(await pressUntil(editor.UNDO_COMMAND, file)).toBeDefined();
      await visit('Quote 1, content');
      await visit('Author Name');
      expect(ref.current?.getMarkdown()).toBe(file);
    });

    it('stays when the author takes back the removal of the quote', async () => {
      await openAndPick(slideOf(quoteOf('Ada', 'Lake', 'old.png')));
      await removeFirstQuote();
      expect(ref.current?.getMarkdown()).not.toContain('Lake');
      const hasQuote = () => document.querySelector('[role=quote]') !== null;
      for (let press = 0; !hasQuote(); press++) {
        if (press === 12) throw new Error('The quote does not come back');
        await editor.act(async () => {
          slideEditor().dispatchCommand(editor.UNDO_COMMAND, undefined);
        });
      }
      await visit('Author Name');
      expect(ref.current?.getMarkdown()).toBe(
        slideOf(quoteOf('Ada', 'Lake', 'new.png')),
      );
    });

    it('does not go to another quote when its own is removed', async () => {
      const second = quoteOf('Ben', 'Shore', 'old.png');
      await openAndPick(slideOf(quoteOf('Ada', 'Lake', 'old.png'), second));
      await removeFirstQuote();
      expect(ref.current?.getMarkdown()).toBe(slideOf(second));
      await visit('Author Name');
      expect(ref.current?.getMarkdown()).toBe(slideOf(second));
    });
  });

  it('gives no waiting text of its own to a list of sections', async () => {
    await open(`Intro\n\n${tabs('Lake')}`);
    await typeAndLeave('Visit tab content', ' shore');
    // The second press takes the tab back in the list, and so not in the slide.
    for (let press = 0; press < 2; press++) {
      await editor.act(async () => {
        slideEditor().dispatchCommand(editor.UNDO_COMMAND, undefined);
      });
      expect(editor.getFieldDrafts(slideEditor())).toEqual([]);
    }
  });
});
