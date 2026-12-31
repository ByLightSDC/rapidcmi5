import { fireEvent, getByRole } from '@testing-library/dom';
import { execFileSync } from 'child_process';
import { builtinModules } from 'module';

/** Node's own timers, which the fake clock of a case does not stop. */
export const { setTimeout: realTimeout, setImmediate: nextTurn } =
  process.getBuiltinModule('node:timers');

/**
 * Loads the real editor with its plugins and forms. Jest replaces the editor
 * library with a mock, so the modules that the entry exports are bundled
 * first, in their own process because the bundler does not work inside jsdom.
 * The bundle runs as a script of the page and brings its own React, so every
 * render and update goes through its act. Paths in the entry are relative to
 * this folder.
 */
export function loadEditor<Bundle>(entry: string): Bundle {
  const options = {
    stdin: { contents: entry, resolveDir: __dirname, loader: 'ts' },
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"test"' },
    external: builtinModules,
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    outfile: 'editor.js',
    write: false,
    logLevel: 'error',
  };
  const build = `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    const file = result.outputFiles.find(({ path }) => path.endsWith('.js'));
    process.stdout.write(file.text);
  `;
  const code = execFileSync(process.execPath, ['-e', build], {
    cwd: __dirname,
    encoding: 'utf8',
    maxBuffer: 2 ** 29,
  });
  const script = document.createElement('script');
  let loaded: Bundle | undefined;
  let failure: unknown;
  Object.assign(script, {
    require,
    ready: (modules: Bundle) => {
      loaded = modules;
    },
    fail: (error: unknown) => {
      failure = error;
    },
  });
  script.textContent = `((page) => {
    const module = { exports: {} };
    try {
      ((module, exports, require) => {
        ${code}
      })(module, module.exports, page.require);
      page.ready(module.exports);
    } catch (error) {
      page.fail(error);
    }
  })(document.currentScript);`;
  try {
    document.head.appendChild(script);
  } finally {
    script.remove();
  }
  if (failure) throw failure;
  if (!loaded) throw new Error('The editor bundle did not load');
  return loaded;
}

/**
 * Supplies what jsdom lacks and the editor calls while it renders. None of
 * them is on the path of a form save, a slide change or a view change, and
 * none of them scrolls, so these specs cannot see a scroll position.
 * @returns A function that puts the page back as it was.
 */
export function addBrowserGaps() {
  class NoResize {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  }
  // React schedules work through a message channel when it runs in a browser.
  class Channel {
    port1: { onmessage: ((event: { data: undefined }) => void) | null } = {
      onmessage: null,
    };
    port2 = {
      postMessage: () =>
        nextTurn(() => this.port1.onmessage?.({ data: undefined })),
    };
  }
  // The selector engine of jsdom rejects a :has() rule of the lesson theme
  // when a text field measures itself, which a browser accepts.
  const { getComputedStyle } = window;
  const computeStyle = (element: Element) => {
    try {
      return getComputedStyle(element);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'SyntaxError')) {
        throw error;
      }
      return getComputedStyle(document.createElement(element.tagName));
    }
  };
  // jsdom lays nothing out, so a text range has no boxes. The source editor
  // measures ranges and logs an error for each one it cannot measure.
  const noBox = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  };
  const gaps: [object, string, unknown][] = [
    [window, 'getComputedStyle', computeStyle],
    [window, 'ResizeObserver', NoResize],
    [window, 'MessageChannel', Channel],
    [document, 'queryCommandSupported', () => false],
    [Element.prototype, 'scrollTo', () => undefined],
    [Element.prototype, 'scrollBy', () => undefined],
    [Range.prototype, 'getClientRects', () => []],
    [Range.prototype, 'getBoundingClientRect', () => noBox],
  ];
  const originals = gaps.map(
    ([target, name]) =>
      [target, name, Object.getOwnPropertyDescriptor(target, name)] as const,
  );
  for (const [target, name, value] of gaps) {
    Object.defineProperty(target, name, { configurable: true, value });
  }
  return () => {
    for (const [target, name, original] of originals) {
      if (original) Object.defineProperty(target, name, original);
      else Reflect.deleteProperty(target, name);
    }
  };
}

/** Match a browser's selection when a button takes focus from the slide. */
export function keepSlideSelectionOnFocus() {
  // jsdom moves the selection to every element that gets the focus. A browser
  // only does that for a text field.
  const { focus } = HTMLElement.prototype;
  const spy = jest
    .spyOn(HTMLElement.prototype, 'focus')
    .mockImplementation(function (this: HTMLElement, options) {
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
      focus.call(this, options);
      if (range && !(this instanceof HTMLInputElement)) {
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    });
  return () => spy.mockRestore();
}

/** More renders its actions in a portal outside the editor container. */
export async function clickMoreTool(
  label: string,
  run: (work: () => unknown) => Promise<void>,
) {
  await run(() =>
    fireEvent.click(
      getByRole(document.body, 'button', {
        name: 'More formatting and Markdown',
      }),
    ),
  );
  const menu = getByRole(document.body, 'dialog', { name: 'More slide tools' });
  await run(() => fireEvent.click(getByRole(menu, 'button', { name: label })));
}
