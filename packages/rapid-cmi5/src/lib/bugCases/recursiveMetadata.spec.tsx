import { execFileSync } from 'child_process';

let bundle: string;

// Jest substitutes the editor, so build the installed browser modules outside jsdom.
beforeAll(() => {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, frontmatterPlugin } from '@mdxeditor/editor';
        import { act, createRef } from 'react';
        import { createRoot } from 'react-dom/client';
        import { frontmatterCheckPlugin } from '../../../../ui/src/lib/cmi5/mdx/plugins/frontmatter';
        import { ErrorBoundary } from '../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';

        export async function open(markdown,readOnly) {
          const container = document.body.appendChild(document.createElement('div'));
          const root = createRoot(container);
          const ref = createRef();
          try {
            await act(async () => root.render(
              <ErrorBoundary>
                <MDXEditor ref={ref} readOnly={readOnly} markdown="Ready"
                  plugins={[frontmatterPlugin(),frontmatterCheckPlugin()]} />
              </ErrorBoundary>
            ));
            if (!ref.current || container.textContent !== 'Ready') throw new Error('Editor did not mount');
            await act(async () => ref.current.setMarkdown(markdown));
            return {text:container.textContent, saved:ref.current?.getMarkdown()};
          } finally {
            await act(async () => root.unmount());
          }
        }
      `,
      loader: 'jsx',
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'iife',
    globalName: 'slide',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"test"' },
    outfile: 'editor.js',
    write: false,
  };
  bundle = execFileSync(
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
}, 60000);

const content = (header: string) =>
  `---\n${header}\n---\n\nA walk around the lake`;
const recursive = content('route: &route [*route]');
const ordinary = content('route: &route [lake]\nreturn: *route');

// A blocked render cannot run its own timeout, so bound the whole visit from the parent.
function open(
  markdown: string,
  readOnly: boolean,
): { text: string; saved?: string } {
  const script = `
    const {JSDOM} = require('jsdom');
    const dom = new JSDOM('', {runScripts:'outside-only', pretendToBeVisual:true});
    const {window} = dom;
    window.IS_REACT_ACT_ENVIRONMENT = true;
    require('vm').runInContext(require('fs').readFileSync(0,'utf8'), dom.getInternalVMContext());
    window.MessageChannel = require('worker_threads').MessageChannel;
    const unexpected = [];
    window.addEventListener('error', ({error}) => {
      if (String(error) !== 'RangeError: Maximum call stack size exceeded') unexpected.push(String(error));
    });
    window.slide.open(${JSON.stringify(markdown)},${readOnly}).then(result=>{
      if (unexpected.length) throw new Error(unexpected.join(' '));
      if (result.text === 'Ready') throw new Error('Slide did not change');
      process.stdout.write(JSON.stringify(result), () => process.exit(0));
    }, error => {
      console.error(error);
      process.exit(1);
    });
  `;
  const result = execFileSync(process.execPath, ['-e', script], {
    cwd: __dirname,
    encoding: 'utf8',
    input: bundle,
    timeout: 4000,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  return JSON.parse(result);
}

describe.each([false, true])(
  'slide metadata with readOnly = %s',
  (readOnly) => {
    it('opens a reference to an earlier value', () => {
      const result = open(ordinary, readOnly);
      expect(result.text).toBe('A walk around the lake');
      expect(result.saved).toBe(ordinary);
    });
  },
);

describe('a route that refers to itself', () => {
  let slide: ReturnType<typeof open>;
  describe('editing', () => {
    beforeEach(() => {
      slide = open(recursive, false);
    });
    // The author loses access to the original header and body when the editor crashes.
    it.failing('keeps the entire source available for repair', () => {
      expect(slide.saved).toBe(recursive);
    });
  });
  describe('playback', () => {
    beforeEach(() => {
      slide = open(recursive, true);
    });
    // The reader loses the lesson text when its header cannot be displayed.
    it.failing('shows the lesson body', () => {
      expect(slide.text).toBe('A walk around the lake');
    });
  });
});
