import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = Pick<
  typeof Lexical,
  '$getRoot' | '$isElementNode' | 'getNearestEditorFromDOMNode'
> &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      onError: (payload: { error: string }) => void,
    ) => React.ReactElement;
  };

// Jest substitutes the editor, so bundle the browser modules together outside jsdom.
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, linkPlugin, listsPlugin, realmPlugin } from '@mdxeditor/editor';
        import { configureStore } from '@reduxjs/toolkit';
        import { Provider } from 'react-redux';
        import { footnotePlugin } from '../cmi5/mdx/plugins/footnote';
        import { FootnoteDefinitionDescriptor } from '../cmi5/mdx/plugins/footnote/FootnoteDefinitionDescriptor';
        import { FootnoteReferenceDescriptor } from '../cmi5/mdx/plugins/footnote/FootnoteReferenceDescriptor';
        import { keepBlockPlugin } from '../cmi5/mdx/plugins/shared/keepBlockPlugin';
        import { htmlPlugin } from '../cmi5/mdx/plugins/html';
        import { rc5TablePlugin } from '../cmi5/mdx/plugins/table';
        import { headingsPlugin } from '../cmi5/mdx/plugins/TOC';
        import { editorInPlayback$ } from '../cmi5/mdx/state/vars';
        import { commonAppReducer } from '../redux/commonAppReducer';
        export { $getRoot, $isElementNode, getNearestEditorFromDOMNode } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';

        const authoring = realmPlugin({ init: realm => realm.pub(editorInPlayback$, false) });
        const store = configureStore({ reducer: { commonApp: commonAppReducer } });
        export const slide = (ref, onError) => (
          <Provider store={store}>
            <MDXEditor ref={ref} markdown="Ready" onError={onError} plugins={[
              authoring(),
              footnotePlugin({
                footnoteDefinitionEditorDescriptors: [FootnoteDefinitionDescriptor],
                footnoteReferenceEditorDescriptors: [FootnoteReferenceDescriptor],
              }),
              keepBlockPlugin(), htmlPlugin(), listsPlugin(), linkPlugin(),
              rc5TablePlugin(), headingsPlugin(),
            ]} />
          </Provider>
        );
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
    loader: { '.svg': 'dataurl', '.png': 'dataurl' },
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
    ready: (modules: Bundle) => {
      loaded = modules;
    },
  });
  script.textContent = `(() => {
    ${code}
    document.currentScript.ready(installedEditor);
  })();`;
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

// The table watches its size, and jsdom has no layout that could change.
class StillObserver {
  observe = () => undefined;
  unobserve = () => undefined;
  disconnect = () => undefined;
}

let editor: Bundle;
beforeAll(() => {
  // The table reports each render.
  jest.spyOn(console, 'log').mockImplementation();
  editor = loadEditor();
  Object.assign(window, {
    MessageChannel: TaskChannel,
    ResizeObserver: StillObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // The editor scrolls to the selection, which has no position in jsdom.
  Object.assign(Range.prototype, {
    getBoundingClientRect: () => document.body.getBoundingClientRect(),
  });
}, 60000);

let close: () => Promise<void>;
afterEach(() => close());

/** Opens the slide and returns the ways an author edits it. */
async function open(markdown: string) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<Editor.MDXEditorMethods>();
  const errors: string[] = [];
  const checkError = ({ error }: ErrorEvent) => errors.push(String(error));
  window.addEventListener('error', checkError);
  close = async () => {
    await editor.act(async () => root.unmount());
    container.remove();
    window.removeEventListener('error', checkError);
    expect(errors).toEqual([]);
  };
  await editor.act(async () =>
    root.render(editor.slide(ref, ({ error }) => errors.push(error))),
  );
  expect(container.textContent).toBe('Ready');
  await editor.act(async () => ref.current?.setMarkdown(markdown));

  // The first field on the page is the slide itself.
  const getField = (selector = '[contenteditable=true]') => {
    const field = container.querySelector(selector);
    if (!field) throw new Error(`Missing field ${selector}`);
    return field;
  };
  const updateParagraph = (
    field: Element,
    start: string,
    change: (paragraph: Lexical.ElementNode) => void,
  ) =>
    editor.act(async () => {
      editor.getNearestEditorFromDOMNode(field)?.update(
        () => {
          const paragraph = editor
            .$getRoot()
            .getChildren()
            .find((node) => node.getTextContent().startsWith(start));
          if (!editor.$isElementNode(paragraph)) {
            throw new Error(`Missing paragraph ${start}`);
          }
          change(paragraph);
        },
        { discrete: true },
      );
    });
  const press = (key: KeyboardEventInit) =>
    editor.act(async () => {
      getField().dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          ...key,
        }),
      );
    });

  return {
    /** Shows each paragraph below the table, with a star for a citation. */
    paragraphs: () =>
      Array.from(getField().children).flatMap((element) => {
        const copy = element.cloneNode(true) as Element;
        copy.querySelectorAll('sup').forEach((sup) => sup.replaceWith('*'));
        const isText = copy.matches('p') && !copy.querySelector('table');
        return isText && copy.textContent ? [copy.textContent] : [];
      }),
    /** Returns the identifier of each citation shown in a table cell. */
    cellCitations: () =>
      Array.from(getField().querySelectorAll('td sup'), (sup) => sup.id),
    /**
     * Selects a citation in the paragraph and deletes it with the keyboard. The
     * first citation follows the first text, so it is child 1 of the paragraph.
     */
    async removeCitation(start: string, index = 1) {
      await updateParagraph(getField(), start, (paragraph) => {
        paragraph.select(index, index + 1);
      });
      await press({ key: 'Backspace' });
    },
    undo: () => press({ key: 'z', ctrlKey: true }),
    /** Types a mark at the end of the paragraph and leaves the field. */
    async type(start: string, selector?: string) {
      const field = getField(selector);
      await updateParagraph(field, start, (paragraph) => {
        paragraph.selectEnd().insertText('!');
      });
      await editor.act(async () => {
        field.dispatchEvent(new FocusEvent('blur'));
      });
    },
    save: () => ref.current?.getMarkdown() ?? '',
    /** Returns the errors so far and leaves none for the check on closing. */
    takeErrors: () => errors.splice(0),
  };
}

const note = '[^depth]: Measured in May';
const savedNotes = (saved: string) =>
  saved.split('\n').filter((line) => line.startsWith('[^depth]:'));

const table = (cell: string) =>
  `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>${cell}</td></tr></tbody></table>`;
const cited = `North[^depth] shore\n\nSouth[^depth] shore\n\n${note}`;

describe('undoing the removal of a citation', () => {
  let slide: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    slide = await open(cited);
    expect(slide.paragraphs()).toEqual(['North* shore', 'South* shore']);
    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North shore', 'South* shore']);
    await slide.undo();
    expect(slide.paragraphs()).toEqual(['North* shore', 'South* shore']);
  });

  it('keeps the note when the same citation is removed again', async () => {
    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North shore', 'South* shore']);
    expect(savedNotes(slide.save())).toEqual([note]);
  });

  describe('and removing the other one', () => {
    let saved: string;
    beforeEach(async () => {
      await slide.removeCitation('South');
      expect(slide.paragraphs()).toEqual(['North* shore', 'South shore']);
      saved = slide.save();
      expect(saved).toContain('North[^depth] shore\n');
    });
    // The restored citation points to a note that is gone from the slide.
    it.failing('keeps the note of the restored citation', () => {
      expect(savedNotes(saved)).toEqual([note]);
    });
  });
});

describe('undoing the removal of the second citation in a paragraph', () => {
  let result: { notes: string[]; errors: string[] };
  beforeEach(async () => {
    const slide = await open(
      `North[^depth] and South[^depth] shore\n\n${note}`,
    );
    expect(slide.paragraphs()).toEqual(['North* and South* shore']);
    await slide.removeCitation('North', 3);
    expect(slide.paragraphs()).toEqual(['North* and South shore']);
    await slide.undo();
    expect(slide.paragraphs()).toEqual(['North* and South* shore']);
    expect(savedNotes(slide.save())).toEqual([note]);
    expect(slide.takeErrors()).toEqual([]);

    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North and South* shore']);
    const saved = slide.save();
    expect(saved).toContain('North and South[^depth] shore');
    const errors = slide.takeErrors();
    // Only the error of the lost note may reach the marked case.
    errors.forEach((error) =>
      expect(error).toContain('Lexical node does not exist in active editor'),
    );
    result = { notes: savedNotes(saved), errors };
  });
  // The note stays in the slide, but its text is gone.
  it.failing('keeps the text of the note when the first is removed', () => {
    expect(result).toEqual({ notes: [note], errors: [] });
  });
});

/** Types below the table, then reopens the slide and types in the cell. */
async function saveTwice(markdown: string) {
  let slide = await open(markdown);
  await slide.type('North');
  const first = slide.save();
  expect(first).toContain(' shore!\n');
  await close();

  slide = await open(first.replace('!', ''));
  await slide.type('Deep', 'td [contenteditable=true]');
  const second = slide.save();
  expect(second).toContain('!</td>');
  return [first, second].map((saved) => {
    const [tableLine, , paragraph] = saved.replace('!', '').split('\n');
    expect(paragraph).toBe('North[^depth] shore');
    expect(savedNotes(saved)).toEqual([note]);
    return tableLine;
  });
}

it('keeps a table above a citation through two edits', async () => {
  const plain = table('Deep');
  const saves = await saveTwice(`${plain}\n\nNorth[^depth] shore\n\n${note}`);
  expect(saves).toEqual([plain, plain]);
});

describe('a citation in a cell', () => {
  const live = table('Deep[^depth]');
  let saves: string[];
  beforeEach(async () => {
    saves = await saveTwice(`${live}\n\nNorth[^depth] shore\n\n${note}`);
  });
  // The citation becomes a fixed number that no longer follows its note.
  it.failing('stays live through two edits', () => {
    expect(saves).toEqual([live, live]);
  });
});

describe('a note that is cited in a cell and below the table', () => {
  let slide: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    slide = await open(`${table('Deep[^depth]')}\n\n${cited}`);
    expect(slide.cellCitations()).toEqual(['fnref:depth']);
    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North shore', 'South* shore']);
  });

  it('stays while it is cited below the table', () => {
    expect(savedNotes(slide.save())).toEqual([note]);
  });

  describe('after its last citation below the table is removed', () => {
    let saved: string;
    beforeEach(async () => {
      await slide.removeCitation('South');
      expect(slide.paragraphs()).toEqual(['North shore', 'South shore']);
      expect(slide.cellCitations()).toEqual(['fnref:depth']);
      saved = slide.save();
      expect(saved).toContain('<td>Deep');
    });
    // The learner sees a citation in the table and no note for it.
    it.failing('stays for the cell', () => {
      expect(savedNotes(saved)).toEqual([note]);
    });
  });
});
