/** Checks what each entry of the block library writes, in the real editor. */
import { fireEvent, screen, within } from '@testing-library/dom';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as DrawersModule from './drawers';
import {
  addBrowserGaps,
  loadEditor,
  nextTurn,
} from '../../../../bugCases/editorBundle.spec.helper';

type Bundle = Pick<
  typeof Lexical,
  | '$getRoot'
  | '$isElementNode'
  | '$setSelection'
  | 'getNearestEditorFromDOMNode'
> &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof DrawersModule, 'drawerMode$' | 'DRAWER_TYPE'> & {
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      markdown: string,
    ) => React.ReactElement;
    setScenario: (scenario: unknown) => void;
    showForms: (shows: boolean) => void;
    setLesson: (slides: string[], openSlide: number) => void;
  };

const entry = `
import { createElement as h } from 'react';
import { MDXEditor, addComposerChild$, codeBlockPlugin, diffSourcePlugin, directivesPlugin, listsPlugin, quotePlugin, realmPlugin, thematicBreakPlugin } from '@mdxeditor/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import * as ui from '@rapid-cmi5/ui';
import { store } from '../state/store/store';
import { navigateSlide, updateCourseData, updateScenario } from '../state/store/courseBuilderReducer';
import { CurrentLessonAssetsContext } from '../state/course/LessonAssetsContext';
import { ActivityDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/ActivityDirectiveDescriptor';
import { LayoutBoxDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/layout-box/LayoutBoxDirectiveDescriptor';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { BlockLibraryDrawer } from '../design-tools/rapidcmi5_mdx/toolbar/components/BlockLibraryDrawer';
import { drawerMode$, DRAWER_TYPE } from '../design-tools/rapidcmi5_mdx/toolbar/components/drawers';
export { drawerMode$, DRAWER_TYPE };
export { $getRoot, $isElementNode, $setSelection, getNearestEditorFromDOMNode } from 'lexical';
export { act, createRef } from 'react';
export { createRoot } from 'react-dom/client';

const directiveDescriptors = [
  ActivityDirectiveDescriptor,
  LayoutBoxDirectiveDescriptor,
  ...Object.entries(ui).filter(([key]) => key.endsWith('DirectiveDescriptor')).map(([, value]) => value),
];
let showsForms = false;
export const showForms = (shows) => {
  showsForms = shows;
};
const library = realmPlugin({
  init: (realm) => {
    realm.pub(addComposerChild$, BlockLibraryDrawer);
    if (showsForms) realm.pub(ui.editorInPlayback$, false);
    realm.pub(drawerMode$, DRAWER_TYPE.BLOCK);
  },
});
const lessonAssets = {
  getAsset: async (_type, name) => './Assets/Images/' + name,
  getAllAssets: async () => [],
  getLocalFileBlob: async () => null,
  getLocalFileBlobUrl: async () => null,
};
export const setScenario = (scenario) =>
  store.dispatch(updateScenario({ scenario }));
export const setLesson = (slides, openSlide) => {
  store.dispatch(updateCourseData({
    courseTitle: 'Course',
    courseId: 'https://example.com/course',
    blocks: [{ blockName: 'Block', aus: [{
      auName: 'Lesson',
      slides: slides.map((content, index) => ({ slideTitle: 'Slide ' + index, content })),
    }] }],
  }));
  store.dispatch(navigateSlide(openSlide));
};
export const slide = (ref, markdown) =>
  h(ThemeProvider, { theme: ui.lightTheme },
    h(NotificationsProvider, null,
      h(Provider, { store },
        h(QueryClientProvider, { client: new QueryClient() },
          h(CurrentLessonAssetsContext.Provider, { value: lessonAssets },
            h(MDXEditor, { ref, markdown, plugins: [
              codeBlockPlugin({ defaultCodeBlockLanguage: 'js', codeBlockEditorDescriptors: [
                { priority: 0, match: () => true, Editor: ({ code }) => code },
              ] }),
              directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
              ui.animationDirectivePlugin(), ui.keepBlockPlugin(),
              imagePlugin(), videoPlugin(), audioPlugin(), library(),
              ui.htmlPlugin(), listsPlugin(), quotePlugin(), ui.rc5TablePlugin(),
              thematicBreakPlugin(), ui.headingsPlugin(),
            ] }))))));
`;

let editor: Bundle;
let ref: React.RefObject<Editor.MDXEditorMethods>;
let container: HTMLElement;
let root: ReturnType<Bundle['createRoot']>;
let removeGaps: () => void;

beforeAll(() => {
  removeGaps = addBrowserGaps();
  document.execCommand = () => false;
  Object.assign(window, {
    matchMedia: () => ({
      matches: false,
      addListener: () => 0,
      removeListener: () => 0,
      addEventListener: () => 0,
      removeEventListener: () => 0,
    }),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // jsdom moves the selection to every element that gets the focus. A browser
  // only does that for a text field.
  const { focus } = HTMLElement.prototype;
  jest.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
    this: HTMLElement,
    options,
  ) {
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
    focus.call(this, options);
    if (range && !(this instanceof HTMLInputElement)) {
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  });
  editor = loadEditor<Bundle>(entry);
}, 60000);
afterAll(() => removeGaps());

const settle = async () => {
  for (let turn = 0; turn < 5; turn++) {
    await editor.act(() => new Promise<void>((resolve) => nextTurn(resolve)));
  }
};
const click = async (element: Element) => {
  await editor.act(async () => {
    fireEvent.click(element);
  });
  await settle();
};
type Cursor = 'end' | 'none' | 'selection';
async function open(markdown: string, cursor: Cursor) {
  container = document.body.appendChild(document.createElement('div'));
  root = editor.createRoot(container);
  ref = editor.createRef<Editor.MDXEditorMethods>();
  await editor.act(async () => root.render(editor.slide(ref, markdown)));
  await settle();
  const element = container.querySelector('[contenteditable=true]');
  const lexical = element && editor.getNearestEditorFromDOMNode(element);
  if (!lexical) throw new Error('no editor');
  await editor.act(async () => {
    lexical.update(
      () => {
        if (cursor === 'none') editor.$setSelection(null);
        else if (cursor === 'end') editor.$getRoot().selectEnd();
        else {
          const paragraph = editor.$getRoot().getFirstChild();
          if (editor.$isElementNode(paragraph)) paragraph.select(0, 1);
        }
      },
      { discrete: true },
    );
  });
  await settle();
}
afterEach(async () => {
  await editor.act(async () => {
    root.unmount();
    editor.setScenario(undefined);
    editor.setLesson([], 0);
    editor.showForms(false);
  });
  container.remove();
});

const search = () => screen.getByRole<HTMLInputElement>('combobox');
const type = (value: string) =>
  editor.act(async () => {
    fireEvent.change(search(), { target: { value } });
  });
const press = async (key: string) => {
  await editor.act(async () => {
    fireEvent.keyDown(search(), { key });
  });
  await settle();
};
const names = () =>
  screen
    .queryAllByRole('option')
    .map((row) => row.querySelector('p')?.textContent);
const marked = () =>
  document.getElementById(search().getAttribute('aria-activedescendant') ?? '');
const option = (id: string) => screen.getByTestId(`insert-${id}`);
/** Reads the slide without the random part of the activity ids. */
const readSlide = () =>
  ref.current
    ?.getMarkdown()
    .replace(/"((?:quiz|ctf|code-runner)-)[^"]+"/, '"$1ID"');

const activity = (name: string, width: string, data: object) =>
  `:::${name}{contentWidth="${width}"}\n\`\`\`json\n${JSON.stringify(data, null, 1)}\n\`\`\`\n:::`;
const parts = (name: string, part: string, label: string) =>
  `::::${name}{style="margin: 4px;"}\n${[1, 2, 3]
    .map(
      (n) =>
        `:::${part}{title="${label} ${n} Title"}\n${label} ${n} Content Goes Here\n:::`,
    )
    .join('\n\n')}\n::::`;
const cells = (tag: string) => `<tr>${`<${tag}></${tag}>`.repeat(3)}</tr>`;

/**
 * Each block with the name that the library had for it before it became one
 * list, and the text that the button of that name wrote.
 */
const blocks: [id: string, oldName: string, text: string][] = [
  [
    'activity-quiz',
    'Quiz',
    activity('quiz', 'medium', {
      cmi5QuizId: 'quiz-ID',
      completionRequired: 'passed',
      moveOnCriteria: 'completed-and-passed',
      passingScore: 80,
      questions: [],
      title: 'Quiz',
    }),
  ],
  [
    'activity-scenario',
    'Scenario',
    activity('scenario', 'medium', {
      uuid: '',
      name: '',
      moveOnCriteria: 'completed',
    }),
  ],
  [
    'activity-ctf',
    'Capture The Flag',
    activity('ctf', 'large', {
      title: 'Capture The Flag',
      questions: [],
      cmi5QuizId: 'ctf-ID',
      completionRequired: 'attempted',
      moveOnCriteria: 'completed-and-passed',
      passingScore: 100,
    }),
  ],
  [
    'activity-codeRunner',
    'Code Runner',
    activity('codeRunner', 'medium', {
      title: 'Code Runner',
      description: '',
      evaluator: '',
      student: '',
      cmi5QuizId: 'code-runner-ID',
      moveOnCriteria: 'completed',
      languageVersion: '3.12.3',
      programmingLanguage: 'python3',
    }),
  ],
  ...[
    ['note', 'Note'],
    ['abstract', 'Abstract'],
    ['info', 'Info'],
    ['tip', 'Tip'],
    ['success', 'Success'],
    ['question', 'Question'],
    ['warning', 'Warning'],
    ['failure', 'Failure'],
    ['danger', 'Danger'],
    ['bug', 'Bug'],
    ['example', 'Example'],
    ['quote', 'Quote'],
  ].map(([type, title]): [string, string, string] => [
    `callout-${type}`,
    type,
    `:::${type}{title="${title}" collapse="closed"}\n:::`,
  ]),
  [
    'accordion',
    'Accordion',
    parts('accordion', 'accordionContent', 'Accordion'),
  ],
  [
    'columns',
    'Layout Grid',
    '::::gridContainer{style="margin: 4px;"}\n:::grid\nGrid Content Goes Here\n:::\n::::',
  ],
  [
    'quotation',
    'Quotes',
    '::::quotes{preset="1" style="margin: 4px;"}\n:::quoteContent{author="Alex Mercer, Senior Threat Intelligence Analyst" avatar="./Assets/Images/quoteAuthorPlaceholder.png"}\n"The question isn\'t whether you\'ve been breached — it\'s whether you know about it yet."\n:::\n::::',
  ],
  [
    'statement',
    'Statements',
    '::::statements{preset="1"}\n:::statement\nStop chasing every alert in the queue. Step back, breathe, and look at the full picture. The signal is there. The pattern is clear. There\'s a threat to neutralize.\n:::\n::::',
  ],
  ['steps', 'Stepper', parts('steps', 'stepContent', 'Step')],
  [
    'table',
    'Table',
    `<table class="rc5-table"><thead>${cells('th')}</thead><tbody>${cells('td').repeat(2)}</tbody></table>`,
  ],
  ['tabs', 'Tabs', parts('tabs', 'tabContent', 'Tab')],
  ['divider', 'Thematic Break', '***'],
  ['code', 'Code Block', '```js\n```'],
  [
    'download',
    'File',
    ':::download{contentWidth="small"}\n```json\n{\n "files": []\n}\n```\n:::',
  ],
  [
    'mermaid',
    'Mermaid Diagram',
    '```mermaid\nflowchart LR\n    A[Start] --> B{Decision}\n    B -->|Yes| C[Do this]\n    B -->|No| D[Do that]\n```',
  ],
  ['youtube', 'YouTube', '::youtube{#dQw4w9WgXcQ}'],
];

/** Answers the form that some blocks open before they are inserted. */
async function answerForm(id: string) {
  if (id === 'youtube') {
    const form = within(screen.getByRole('dialog'));
    await editor.act(async () => {
      fireEvent.change(form.getAllByRole('textbox')[0], {
        target: { value: 'dQw4w9WgXcQ' },
      });
    });
    await click(form.getByRole('button', { name: 'Insert' }));
  } else if (id === 'quotation' || id === 'statement') {
    await click(screen.getByRole('button', { name: 'Apply' }));
  }
}

describe('what the library writes', () => {
  // The place of the block needs a page selection that moves like the one of a
  // browser, so the browser specs check it.
  it.each(blocks)('%s, found as %s', async (id, oldName, text) => {
    await open('Start here.', 'end');
    await type(oldName);
    await click(option(id));
    await answerForm(id);
    expect([`Start here.\n\n${text}`, `${text}\n\nStart here.`]).toContain(
      readSlide(),
    );
  });

  it.each([
    ['image', 'Image', 'Insert Image'],
    ['video', 'Video', 'Insert Video'],
    ['audio', 'Audio', 'Insert Audio'],
  ])('%s opens its own form', async (id, oldName, title) => {
    await open('Start here.', 'end');
    await type(oldName);
    await click(option(id));
    expect(screen.getByRole('dialog').textContent).toContain(title);
    expect(readSlide()).toBe('Start here.');
  });
});

describe('when a block cannot be inserted', () => {
  it.each([
    ['there is no cursor', 'none', 'Click in the content area'],
    ['text is selected', 'selection', "can't be inserted into selections"],
  ] as const)('%s', async (_, cursor, message) => {
    await open('Start here.', cursor);
    await editor.act(async () => {
      fireEvent(document, new Event('selectionchange'));
    });
    expect(screen.getByRole('alert').textContent).toContain(message);
    for (const id of ['accordion', 'columns', 'steps', 'tabs']) {
      await click(option(id));
    }
    expect(readSlide()).toBe('Start here.');
  });

  it('a lesson that has a scenario takes no other', async () => {
    await open('Start here.', 'end');
    await editor.act(async () => editor.setScenario({ name: 'Example' }));
    const row = option('activity-scenario');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.textContent).toContain('This lesson already has a scenario');
    await click(row);
    await type('lab');
    await press('Enter');
    expect(readSlide()).toBe('Start here.');
  });
});

describe('a lesson takes one lab', () => {
  const lab = (name: string) =>
    activity(name, 'medium', { uuid: '', name: '' });
  const many = 'This lesson has more than one lab.';
  const mixed = 'Individual and team labs cannot run in the same lesson.';
  const blocked = 'Learners cannot complete this lesson until you do.';
  const notices = () =>
    screen.queryAllByText(/This lesson has more|cannot run in the same/);

  it('also before the first one is set up', async () => {
    await open('Start here.', 'end');
    await click(option('activity-scenario'));
    const once = readSlide();
    expect(once).toContain(':::scenario');

    const row = option('activity-scenario');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    await click(row);
    expect(readSlide()).toBe(once);
    expect(notices()).toHaveLength(0);
  });

  it.each(['scenario', 'consoles'])(
    'also when the %s is on another slide',
    async (name) => {
      await editor.act(async () =>
        editor.setLesson([lab(name), 'Start here.'], 1),
      );
      await open('Start here.', 'end');
      const row = option('activity-scenario');
      expect(row.getAttribute('aria-disabled')).toBe('true');
      expect(row.textContent).toContain('This lesson already has a scenario');
    },
  );

  it('counts the open slide as it is now, not as it was saved', async () => {
    await editor.act(async () => editor.setLesson([lab('scenario')], 0));
    await open('Start here.', 'end');
    expect(option('activity-scenario').getAttribute('aria-disabled')).not.toBe(
      'true',
    );
  });

  it.each([
    ['scenario', 'scenario', many, false],
    ['consoles', 'consoles', many, false],
    ['scenario', 'consoles', mixed, false],
    ['consoles', 'scenario', mixed, true],
  ])(
    'and tells it at a %s beside a %s',
    async (shown, other, message, isBlocked) => {
      await editor.act(async () =>
        editor.setLesson([lab(shown), lab(other)], 0),
      );
      editor.showForms(true);
      await open(lab(shown), 'none');
      expect(notices()).toHaveLength(1);
      expect(notices()[0].textContent).toContain(message);
      expect(notices()[0].textContent?.includes(blocked)).toBe(isBlocked);
      expect(readSlide()).toContain(`:::${shown}`);
    },
  );
});

describe('the search', () => {
  beforeEach(() => open('Start here.', 'end'));

  it('shows one row for the callouts until it is used', async () => {
    expect(names()).toContain('Callouts');
    expect(names()).not.toContain('Warning');
    await type('callouts');
    expect(names()).toHaveLength(12);
    await type('admonition');
    expect(names()).toHaveLength(12);
  });

  it('opens the callouts from their row', async () => {
    await click(option('callouts'));
    expect(search().value).toBe('callouts');
    expect(names()).toHaveLength(12);
    expect(readSlide()).toBe('Start here.');
  });

  it('says that nothing matches', async () => {
    await type('no such block');
    expect(names()).toEqual([]);
    expect(screen.getByRole('status').textContent).toBe('No matching blocks');
    await press('Enter');
    expect(readSlide()).toBe('Start here.');
  });

  it('marks the block with the exact name first', async () => {
    await type('video');
    expect(names()).toEqual(['Video', 'YouTube']);
    await type('table');
    expect(marked()).toBe(option('table'));
  });
});

describe('the keyboard', () => {
  beforeEach(() => open('Start here.', 'end'));

  it('moves through the rows and around the ends', async () => {
    const rows = screen.getAllByRole('option');
    expect(marked()).toBe(rows[0]);
    await press('ArrowDown');
    expect(marked()).toBe(rows[1]);
    await press('ArrowUp');
    await press('ArrowUp');
    expect(marked()).toBe(rows[rows.length - 1]);
    expect(marked()?.getAttribute('aria-selected')).toBe('true');
    await press('ArrowDown');
    expect(marked()).toBe(rows[0]);
  });

  it('inserts the marked block with Enter', async () => {
    await type('divider');
    await press('Enter');
    expect(readSlide()).toContain('***');
  });

  it('leaves the keys of an input method alone', async () => {
    await type('divider');
    await editor.act(async () => {
      fireEvent.keyDown(search(), { key: 'Enter', isComposing: true });
    });
    await settle();
    expect(readSlide()).toBe('Start here.');
  });

  it('clears the search with Escape', async () => {
    await type('tabs');
    await press('Escape');
    expect(search().value).toBe('');
  });
});
