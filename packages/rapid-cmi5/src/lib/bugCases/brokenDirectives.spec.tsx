import { setImmediate } from 'timers';
import { fireEvent, screen } from '@testing-library/dom';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = typeof Editor &
  Pick<
    typeof Lexical,
    | '$getRoot'
    | '$createTextNode'
    | '$isElementNode'
    | 'getNearestEditorFromDOMNode'
  > &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    descriptorNames: string[];
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      preview: boolean,
    ) => React.ReactElement;
  };

// Jest substitutes the editor, so bundle the browser modules together outside jsdom.
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, directivesPlugin, realmPlugin, codeBlockPlugin, listsPlugin, linkPlugin } from '@mdxeditor/editor';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { Provider } from 'react-redux';
        import { ThemeProvider } from '@mui/material/styles';
        import * as ui from '@rapid-cmi5/ui';
        import { videoPlugin } from '../../index';
        import { store } from '../state/store/store';
        import { ErrorBoundary } from '../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
        import { ActivityDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/ActivityDirectiveDescriptor';
        import { LayoutBoxDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/layout-box/LayoutBoxDirectiveDescriptor';
        export * from '@mdxeditor/editor';
        export { $getRoot, $createTextNode, $isElementNode, getNearestEditorFromDOMNode } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';

        const directiveDescriptors = [
          ActivityDirectiveDescriptor, LayoutBoxDirectiveDescriptor,
          ...Object.entries(ui).filter(([key]) => key.endsWith('DirectiveDescriptor')).map(([, value]) => value)
        ];
        export const descriptorNames = directiveDescriptors.map(descriptor => {
          if (descriptor === ui.InlineAnimDirectiveDescriptor) return 'inline';
          if (descriptor === ui.AdmonitionDirectiveDescriptor) return 'tip';
          if (descriptor === ActivityDirectiveDescriptor) return 'quiz';
          return descriptor.name;
        });
        export function slide(ref, preview) {
          const mode = realmPlugin({ init: realm => realm.pub(ui.editorInPlayback$, preview) });
          return <ThemeProvider theme={ui.lightTheme}>
            <Provider store={store}><QueryClientProvider client={new QueryClient()}>
              <ErrorBoundary>
                <MDXEditor ref={ref} markdown="Ready" readOnly={preview} plugins={[
                  mode(), directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
                  ui.animationDirectivePlugin(), ui.keepBlockPlugin(), videoPlugin(),
                  ui.htmlPlugin(), listsPlugin(), linkPlugin(), ui.headingsPlugin(),
                  codeBlockPlugin({codeBlockEditorDescriptors: [
                    { priority: 0, match: () => true, Editor: ({ code }) => code },
                  ]}),
                ]} />
              </ErrorBoundary>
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
  editor = loadEditor();
  expect(editor.descriptorNames.sort()).toEqual([...names].sort());
  Object.assign(window, {
    MessageChannel: TaskChannel,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
}, 60000);

const frame = (block: string) => `Opening\n\n${block}\n\nEnding`;

function lexicalEditor(element: Element | null) {
  const instance = element && editor.getNearestEditorFromDOMNode(element);
  if (!instance) throw new Error('Missing slide editor');
  return instance;
}

async function click(element: HTMLElement) {
  await editor.act(async () => {
    fireEvent.click(element);
  });
}

type Action = 'remove' | 'repair' | 'preview' | { wrap: string } | 'edit';

const missingStep = "reading 'attributes'";
const missingTitle = 'Cannot convert undefined or null to object';
const missingPreset = "reading 'fontSize'";

async function open(
  block: string,
  action: Action = 'edit',
  expectedError?: string,
) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<Editor.MDXEditorMethods>();
  const unexpected: string[] = [];
  const checkError = ({ error }: ErrorEvent) => {
    const message = String(error);
    if (!expectedError || !message.includes(expectedError))
      unexpected.push(message);
  };
  window.addEventListener('error', checkError);
  try {
    await editor.act(async () =>
      root.render(editor.slide(ref, action === 'preview')),
    );
    expect(container.textContent).toBe('Ready');
    expect(ref.current).toBeTruthy();
    await editor.act(async () => ref.current?.setMarkdown(frame(block)));
    expect(container.textContent).not.toBe('Ready');
    if (action === 'remove') {
      await click(screen.getByLabelText('Edit Steps Settings'));
      const options = screen.getAllByLabelText('tab options');
      await click(options[0]);
      await click(screen.getByText('Remove Tab'));
      expect(screen.queryAllByLabelText('tab options')).toHaveLength(
        options.length - 1,
      );
      await click(screen.getByText('Apply'));
    }
    const editable = '[contenteditable=true]';
    if (typeof action === 'object' && ref.current) {
      const wrapper = action.wrap === quote ? 'quotes' : 'statements';
      await editor.act(async () =>
        ref.current?.setMarkdown(frame(`::::${wrapper}\n${action.wrap}\n::::`)),
      );
    }
    if (action === 'repair' && ref.current) {
      const lexical = lexicalEditor(container.querySelector(editable));
      await editor.act(async () => {
        lexical.update(
          () => {
            const node = editor.$getRoot().getChildAtIndex(1);
            if (!editor.$isDirectiveNode(node))
              throw new Error('Missing steps');
            node.setMdastNode({
              type: 'containerDirective',
              name: 'steps',
              attributes: {},
              children: [
                {
                  type: 'containerDirective',
                  name: 'stepContent',
                  attributes: { title: 'Repaired' },
                  children: [],
                },
              ],
            });
          },
          { discrete: true },
        );
      });
    }
    const edit = action === 'edit' || action === 'remove';
    if (ref.current && edit) {
      // Leaving a nested editor commits its draft before the surrounding paragraph changes.
      await editor.act(async () => {
        container
          .querySelectorAll(`${editable} ${editable}`)
          .forEach((nested) => {
            lexicalEditor(nested).dispatchCommand(
              editor.NESTED_EDITOR_UPDATED_COMMAND,
              undefined,
            );
          });
      });
    }
    if (ref.current && edit) {
      const lexical = lexicalEditor(container.querySelector(editable));
      await editor.act(async () => {
        lexical.update(
          () => {
            const last = editor.$getRoot().getLastChild();
            if (!editor.$isElementNode(last))
              throw new Error('Missing paragraph');
            last.append(editor.$createTextNode('!'));
          },
          { discrete: true },
        );
      });
    }
    const body = container.querySelector('[data-lexical-editor=true]');
    return {
      text: body?.textContent ?? '',
      blockText:
        body?.querySelector(
          block === tip(plain)
            ? '[data-lexical-editor=true] [data-lexical-decorator=true]'
            : '[data-lexical-decorator=true]',
        )?.textContent ?? '',
      enclosed:
        body?.querySelector(
          '[aria-label="Quote layout sections"], [aria-label="Statement layout sections"]',
        )?.textContent ?? '',
      saved: ref.current?.getMarkdown(),
      title: container.querySelector('h2')?.textContent,
      canAddQuestion: !!container.querySelector('button[name="add-question"]'),
      settings: !!container.querySelector('[aria-label="Edit Steps Settings"]'),
    };
  } finally {
    await editor.act(async () => root.unmount());
    container.remove();
    window.removeEventListener('error', checkError);
    expect(unexpected).toEqual([]);
  }
}

const steps = '::::steps\n:::stepContent{title="Visit"}\nLake\n:::\n::::';
const statement = ':::statement\nLake\n:::';
const quote = ':::quoteContent\nLake\n:::';
const quiz = (data: string) => ':::quiz\n```json\n' + data + '\n```\n:::';
const goodQuiz = quiz(
  '{"title":"Lake","cmi5QuizId":"quiz","questions":[],"passingScore":80,"completionRequired":"passed","moveOnCriteria":"completed-and-passed"}',
);
const incomplete = goodQuiz.replace('"questions":[],', '');
const plain = ':::steps\nLake\n:::';
const empty = ':::steps\n:::';
const tip = (block: string) => `::::tip\n${block}\n::::`;
const controls: Record<string, string> = {
  accordion:
    '::::accordion\n:::accordionContent{title="Visit"}\nLake\n:::\n::::',
  tip: ':::tip\nLake\n:::',
  quiz: goodQuiz,
  fx: ':fx[Lake]{type="bold"}',
  imageLabel:
    ':::imageLabel{imageId="photo" title="Lake" x="1" y="1"}\nHill\n:::',
  imageText: ':::imageText{imageId="photo" x="1" y="1"}\nLake\n:::',
  youtube: '::youtube{#lake}',
  layout: ':::layout\nLake\n:::',
  steps,
  tabs: '::::tabs\n:::tabContent{title="Visit"}\nLake\n:::\n::::',
  anim: ':::anim{#rise}\nLake\n:::',
  inline: ':anim[Lake]{#rise}',
  gridContainer: '::::gridContainer\n:::grid{size="12"}\nLake\n:::\n::::',
  quotes: `::::quotes\n${quote}\n::::`,
  statements: `::::statements\n${statement}\n::::`,
};
const names = [
  ...Object.keys(controls),
  'accordionContent',
  'stepContent',
  'tabContent',
  'grid',
  'quoteContent',
  'statement',
];
const video = '<video src="./lake.mp4" controls="true" data-video-id="lake"';
const children = {
  empty: '',
  text: 'Lake',
  list: '* item',
  heading: '# Hill',
  code: '```json\n{"a":1}\n```',
  video: video + '></video>',
  leaf: '::youtube{#lake}',
  nested: controls.statements,
};
const variants = names.flatMap((name) => {
  if (name === 'inline')
    return [{ name, kind: 'strong', block: ':anim[**Lake**]{#rise}' }];

  const parent =
    name === 'statement'
      ? 'statements'
      : name === 'quoteContent'
        ? 'quotes'
        : undefined;
  // Nested editors write paired video tags and can retain a blank paragraph.
  const nestedEditor = !['quiz', 'youtube', 'imageText', 'imageLabel'].includes(
    name,
  );
  const emptyParagraph = nestedEditor && name !== 'fx' && name !== 'steps';

  return Object.entries(children).flatMap(([kind, child]) => {
    // The focused cases already cover plain text and empty steps.
    if (name === 'steps' && kind === 'empty') return [];
    if ((name === 'steps' || parent) && kind === 'text') return [];
    const fence = kind === 'nested' ? ':::::' : ':::';
    const content = kind === 'video' && !nestedEditor ? video + ' />' : child;
    const body = content || emptyParagraph ? content + '\n' : '';
    const block = `${fence}${name}{style="a: {b" title}\n${body}${fence}`;
    return [
      {
        name,
        kind,
        block: parent ? `${fence}:${parent}\n${block}\n${fence}:` : block,
      },
    ];
  });
});

type Slide = Awaited<ReturnType<typeof open>>;
const neighbours = /Opening[\s\S]*Ending!/;
const repairHelp = /edit markdown[\s\S]*repair/i;

it.each(Object.entries(controls))(
  'keeps a valid %s block',
  async (name, block) => {
    const slide = await open(block);
    expect(slide.text).toMatch(neighbours);
    expect(slide.saved).toBe(frame(block) + '!');
    if (name === 'quotes' || name === 'statements')
      expect(slide.enclosed).toContain('Lake');
    if (name === 'quiz') expect(slide.canAddQuestion).toBe(true);
  },
);

const breaksSlide = ({ name, kind }: (typeof variants)[number]) =>
  name === 'steps' && !['leaf', 'nested'].includes(kind);
const intact = variants.filter((item) => !breaksSlide(item));
it.each(intact)('retains $name with $kind content', async ({ block }) => {
  const slide = await open(block);
  expect(slide.text).toMatch(neighbours);
  expect(slide.saved).toBe(frame(block) + '!');
});

const malformed = [
  { name: 'steps', kind: 'no steps', block: empty, error: missingStep },
  { name: 'steps', kind: 'prose first', block: plain, error: missingTitle },
  {
    name: 'statement',
    kind: 'no parent',
    block: statement,
    error: missingPreset,
  },
  {
    name: 'quoteContent',
    kind: 'no parent',
    block: quote,
    error: missingPreset,
  },
];

describe.each([
  ...malformed,
  ...variants
    .filter(breaksSlide)
    .map((item) => ({ ...item, error: missingTitle })),
])('$name with $kind', ({ block, error }) => {
  let slide: Slide;
  beforeEach(async () => {
    slide = await open(block, 'edit', error);
  });
  // A broken block takes both neighbouring paragraphs out of the editor.
  it.failing('lets the author edit the surrounding text', () => {
    expect(slide.text).toMatch(neighbours);
  });
  // The author cannot save the original block with an unrelated edit.
  it.failing('preserves the untouched block in the edited slide', () => {
    expect(slide.saved).toBe(frame(block) + '!');
  });
});

describe.each([
  ...malformed,
  {
    name: 'tip',
    kind: 'malformed steps',
    block: tip(plain),
    error: missingTitle,
  },
])('repairing $name with $kind', ({ block, error }) => {
  let slide: Slide;
  beforeEach(async () => {
    slide = await open(block, 'edit', error);
  });
  // Authors get no instructions for repairing the unreadable block.
  it.failing('shows repair instructions inside the block', () => {
    expect(slide.blockText).toMatch(repairHelp);
  });
});

it('shows the step title inside a tip', async () => {
  const slide = await open(`:::::tip\n${steps}\n:::::`);
  expect(slide.title).toBe('Visit');
  expect(slide.text).toMatch(neighbours);
});
it('keeps malformed steps inside a tip', async () => {
  const slide = await open(tip(plain), 'edit', missingTitle);
  expect(slide.text).toMatch(neighbours);
  expect(slide.saved).toBe(frame(tip(plain)) + '!');
});

it('shows an updated step title', async () => {
  expect((await open(steps, 'repair')).title).toBe('Repaired');
});
describe('correcting the same steps block', () => {
  let slide: Slide;
  beforeEach(async () => {
    slide = await open(plain, 'repair', missingTitle);
  });
  // Once the slide opens, the author must see the corrected step title.
  it.failing('renders the corrected title', () => {
    expect(slide.title).toBe('Repaired');
  });
});

const orphans = [
  ['statement', statement],
  ['quote', quote],
];
it.each(orphans)('wraps a %s in the correct parent', async (_, block) => {
  const wrapped = await open('Lake', { wrap: block });
  expect(wrapped.enclosed).toContain('Lake');
  expect(wrapped.saved).toBe(
    frame(block === quote ? controls.quotes : controls.statements),
  );
});

describe.each(orphans)('restoring the parent of a %s', (_, block) => {
  let slide: Slide;
  beforeEach(async () => {
    slide = await open(block, { wrap: block }, missingPreset);
  });
  // Once the slide opens, restoring the parent must bring the orphaned text back into view.
  it.failing('shows the enclosed text again', () => {
    expect(slide.enclosed).toContain('Lake');
  });
});

const two = steps.replace(
  '\n::::',
  '\n:::stepContent{title="Return"}\nHill\n:::\n::::',
);
it('leaves the remaining step editable', async () => {
  const slide = await open(two, 'remove');
  expect(slide.title).toBe('Return');
  expect(slide.settings).toBe(true);
  expect(slide.text).toMatch(neighbours);
  expect(slide.saved).toContain('Return');
  expect(slide.saved).not.toContain('Visit');
});
describe('removing the last step', () => {
  let slide: Slide;
  beforeEach(async () => {
    slide = await open(steps, 'remove', missingStep);
  });
  // Applying the removal takes the whole slide out of the editor.
  it.failing('leaves the surrounding text editable', () => {
    expect(slide.text).toMatch(neighbours);
  });
  // The author loses the route to add a replacement step.
  it.failing('keeps settings or offers repair in Markdown', () => {
    expect(slide.settings || repairHelp.test(slide.blockText)).toBe(true);
  });
});

it('allows adding questions to a quiz missing its question list', async () => {
  const slide = await open(incomplete);
  expect(slide.canAddQuestion).toBe(true);
  expect(slide.text).toMatch(neighbours);
  expect(slide.saved).toBe(frame(incomplete) + '!');
});
it('previews an empty quiz', async () => {
  const slide = await open(goodQuiz, 'preview');
  expect(slide.blockText).toContain('no questions');
  expect(slide.text).toMatch(/Opening[\s\S]*Ending/);
  expect(slide.saved).toBe(frame(goodQuiz));
});
describe('previewing a quiz missing its question list', () => {
  let slide: Slide;
  beforeEach(async () => {
    slide = await open(incomplete, 'preview', "reading 'length'");
  });
  // Previewing the quiz hides the rest of the slide.
  it.failing('shows both neighbouring paragraphs', () => {
    expect(slide.text).toMatch(/Opening[\s\S]*Ending/);
  });
  // The author gets no local explanation for the missing quiz.
  it.failing('explains the problem in place of the quiz', () => {
    expect(slide.blockText).toMatch(
      /could not be read|cannot be shown|missing questions/i,
    );
  });
  // The crash makes the original quiz source unavailable.
  it.failing('keeps the full slide source', () => {
    expect(slide.saved).toBe(frame(incomplete));
  });
});
