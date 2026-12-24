/** @jest-environment ./src/realMarkdownEnvironment.js */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';
import { AuQuiz } from '../quiz/Quiz';
import { SlideEvent } from './constants/SlideEvents';
import { isPlainAttribute, readStyle } from './authorAttributes';
import { remarkAdmonitions } from './AdmonitionsPlugIn';
import { customRemarkPlugin, knownDirectives } from './CustomPlugIn';
import { remarkKeyboardPlugin } from './KeyboardPlugin';
import { customMarkdownParser } from './MarkDownParser';

// The converter passes a stand-in with the name of the package for each plugin, and gets
// the real one here. So the plugins and their order are those of the product code.
jest.mock('react-markdown', () => {
  const { Markdown, plugins, helpers } = Reflect.get(
    globalThis,
    'realMarkdown',
  );
  const real = (plugin: { name: string }) =>
    typeof plugin === 'function' ? plugin : plugins[plugin.name];
  return {
    __esModule: true,
    Cell: jest.fn(),
    Action: jest.fn(),
    Signal: jest.fn(),
    ...helpers,
    default: (props: Record<string, { name: string }[]>) =>
      Markdown({
        ...props,
        remarkPlugins: props['remarkPlugins'].map(real),
        rehypePlugins: props['rehypePlugins'].map(real),
      }),
  };
});

jest.mock('react-syntax-highlighter', () => ({
  Prism: ({ children }: { children: string }) => <pre>{children}</pre>,
}));

beforeAll(() => {
  Object.defineProperty(window, 'IntersectionObserver', {
    value: class {
      observe = jest.fn();
      unobserve = jest.fn();
      disconnect = jest.fn();
    },
  });
});

const show = (question: string, options = ['Como']) => {
  const { container } = render(
    <AuQuiz
      auProps={{}}
      content={{
        cmi5QuizId: 'lake',
        passingScore: 80,
        moveOnCriteria: MoveOnCriteriaEnum.Completed,
        questions: [
          {
            question,
            cmi5QuestionId: 'question',
            type: QuestionResponse.MultipleChoice,
            typeAttributes: {
              correctAnswer: 0,
              grading: QuestionGrading.Exact,
              options: options.map((text) => ({ text, correct: true })),
            },
          },
        ],
      }}
    />,
  );
  const [text] = Array.from(container.querySelectorAll('.max-w-none'));
  // The first element of the text is the style sheet of its Markdown.
  text.querySelector('style')?.remove();
  return text;
};

const texts = [
  'Connect to host:port',
  'color:red or color:blue',
  'Ratio a:b',
  'Ratio b:a',
  'Note:this',
  'git@example.com:team/repo',
  '(:smile)',
  'host:port[the label]{type="tcp" .fast} here',
  'one:two:three',
  '10:30',
  'Time: noon',
  'https://example.com/x',
  'Press:button or read:code',
];

describe('a colon in a quiz question', () => {
  it.each(texts)('shows "%s" as its author typed it', (typed) => {
    expect(show(typed).textContent?.trim()).toBe(typed);
  });

  it('stays in inline code', () => {
    const text = show('Open `host:port` now');
    expect(text.querySelector('code')).toHaveTextContent('host:port');
  });

  it.each([
    '::name[the label]{kind="deep"}',
    ':::name[the label]{kind="deep"}\nLake *Como*\n\n\n- one\n  - two &amp; <b>three</b>\n:::',
    '::table',
    ':::code\n:::',
  ])('shows the block %j as its author typed it', (typed) => {
    for (const lineEnd of ['\n', '\r\n']) {
      const source = `Before\n\n${typed}\n\nAfter`.replace(/\n/g, lineEnd);
      const [, block, after] = Array.from(show(source).querySelectorAll('p'));
      expect(block.textContent).toBe(typed);
      expect(block.firstElementChild).toHaveStyle({ whiteSpace: 'pre-wrap' });
      expect(after).toHaveTextContent('After');
    }
  });

  it.each([
    ['> ', '> '],
    ['- ', '  '],
  ])('shows a block behind "%s" without the marks around it', (first, next) => {
    const typed = ':::name\n- one\n  - two\n:::';
    const text = show(first + typed.replace(/\n/g, `\n${next}`));
    expect(text.querySelector('span')?.textContent).toBe(typed);
  });

  it.each([
    ':x[hello ++Ctrl+C++]',
    ':x[foo]{title="++Ctrl++"}',
    '::x[hello ++Ctrl+C++]',
    ':::x\nhello ++Ctrl+C++\n:::',
  ])(
    'leaves a shortcut in %j as typed and draws the one behind it',
    (typed) => {
      const text = show(`${typed}\n\nPress ++Alt++ or a:b ++Tab++`);
      expect(text.textContent).toContain(typed);
      const keys = Array.from(text.querySelectorAll('kbd'));
      expect(keys.map((key) => key.textContent)).toEqual(['Alt', 'Tab']);
    },
  );

  it('stays in a callout with a colon in its title, in a list and in a link', () => {
    const text = show(
      '!!! note "Use host:port"\n\n    Or name:value.\n\n- key:value\n- [a:link](https://example.com)',
    );
    expect(text.querySelector('.MuiAlert-root')).toHaveTextContent(
      /^Or name:value\.$/,
    );
    expect(screen.getByRole('link')).toHaveTextContent('a:link');
    expect(screen.getByText('key:value')).toBeInTheDocument();
  });

  it.each([
    ['"Use host:port ++F1++"', 'Use host:port F1', 1],
    ['"Use :x[a ++F1++] now"', 'Use :x[a ++F1++] now', 0],
    [':this', ':this', 0],
    ['', 'note', 0],
  ])('stays in the callout title %s', (title, wanted, keys) => {
    const { Markdown, plugins } = Reflect.get(globalThis, 'realMarkdown');
    const { container } = render(
      <Markdown
        remarkPlugins={[
          customRemarkPlugin,
          remarkAdmonitions,
          plugins['remark-directive'],
          remarkKeyboardPlugin,
        ]}
        rehypePlugins={[plugins['rehype-raw']]}
      >
        {`!!! note ${title}\n\n    Text`}
      </Markdown>,
    );
    const shown = container.querySelector('.admonition-title');
    expect(shown?.textContent).toBe(wanted);
    expect(shown?.querySelectorAll('kbd')).toHaveLength(keys);
  });

  it('is plain text in an answer option and in the review of the answers', () => {
    show('Connect to host:port', texts);
    for (const name of texts) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('radio', { name: 'Ratio a:b' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review Answers' }));
    // The question, the option of the same name and the entry in the review.
    expect(screen.getAllByText('Connect to host:port')).toHaveLength(3);
  });
});

describe('a tag that the player draws', () => {
  it('is one of the names of the parser', () => {
    expect(Array.from(knownDirectives).sort()).toEqual(
      Object.keys(customMarkdownParser()).sort(),
    );
  });

  it('works with its label and attributes, but takes no ref and no event handler', () => {
    const pressed = jest.fn();
    window.addEventListener(SlideEvent.ButtonClick, pressed);
    show(
      'A :fx[deep host:port lake]{type="box" style="color: red" ref="x"} and :button[Press]{tag="go" onclick="x"}.',
    );
    const effect = screen.getByText('deep host:port lake');
    expect(getComputedStyle(effect).color).toBe('rgb(255, 0, 0)');
    fireEvent.click(screen.getByRole('button', { name: 'Press' }));
    expect(pressed.mock.lastCall[0].detail).toEqual({ tag: 'go' });
    window.removeEventListener(SlideEvent.ButtonClick, pressed);
  });

  it.each([
    [':code[hello]', 'hello'],
    [':code[*this*]', '<em>this</em>'],
    ['::code[*hello*]', '<em>hello</em>'],
    [':::code\nhello\n:::', '<p>hello</p>'],
  ])('draws the code tag %j', (typed, inner) => {
    expect(show(typed).querySelector('code')?.innerHTML).toBe(inner);
  });

  it('gives a code block of more than one line to the highlighter', () => {
    const text = show('```js\nconst a = 1;\nconst b = 2;\n```');
    expect(text.querySelector('pre pre')?.textContent).toBe(
      'const a = 1;\nconst b = 2;\n',
    );
  });
});

describe('the attribute list of an image in a quiz question', () => {
  const lake = '![Lake](https://example.com/lake.png)';
  const image = () =>
    screen.getByRole<HTMLImageElement>('img', { name: 'Lake' });
  /** The named properties only, so that a failure says which one is missing. */
  const styleOf = (element: HTMLElement, wanted: object) =>
    Object.fromEntries(
      Object.keys(wanted).map((name) => [
        name,
        Reflect.get(element.style, name),
      ]),
    );

  it.each([
    ['color:red', { color: 'red' }],
    ['color: red', { color: 'red' }],
    ['color:red;width:50px;', { color: 'red', width: '50px' }],
    ['COLOR: red', { color: 'red' }],
    [
      'backgroundColor: red;maxWidth: 90px;',
      { backgroundColor: 'red', maxWidth: '90px' },
    ],
    [
      'background-image:url(https://example.com/a;b);width:50px',
      { backgroundImage: 'url("https://example.com/a;b")', width: '50px' },
    ],
    [
      'background-image: url(https://example.com/a_b.png?c=1&amp;d=2)',
      { backgroundImage: 'url("https://example.com/a_b.png?c=1&d=2")' },
    ],
    ["font-family: 'A;B'; width: 50px", { width: '50px' }],
    ['color:\\#ff0000', { color: 'rgb(255, 0, 0)' }],
  ])('applies the style "%s"', (style, wanted) => {
    show(`Before ${lake}{: style="${style}"} after a:b`);
    expect(styleOf(image(), wanted)).toEqual(wanted);
  });

  it('applies names in the spelling of React to a table', () => {
    show(
      '<table style="backgroundColor: red;maxWidth: 90px;"><tbody><tr><td>1</td></tr></tbody></table>',
    );
    const wanted = { backgroundColor: 'red', maxWidth: '90px' };
    expect(styleOf(screen.getByRole('table'), wanted)).toEqual(wanted);
  });

  // These are all the styles in the slides of test/old-courses.
  it.each([
    'margin: 4px;',
    'background-color: #ffff00',
    'color: #ff9302;',
    'color: #aa0000',
    'border-width: 2px; border-style: solid; border-color: #000000; border-radius: 4px; border-collapse: separate; border-spacing: 0; overflow: hidden;  --stripe-odd: #d6e4f7; --stripe-even: #ffffff;',
    'background-color: #ff9302;',
  ])('applies all of the style "%s" of an old course', (style) => {
    show(
      `${lake}{: style="${style}"}\n\n<table style="${style}"><tbody><tr><td>1</td></tr></tbody></table>`,
    );
    const wanted = document.createElement('p');
    wanted.style.cssText = style;
    const names = Array.from(wanted.style);
    expect(names.length).toBeGreaterThan(0);
    for (const element of [image(), screen.getByRole('table')]) {
      for (const name of names) {
        expect([name, element.style.getPropertyValue(name)]).toEqual([
          name,
          wanted.style.getPropertyValue(name),
        ]);
      }
    }
  });

  it.each([
    '0: bad',
    'has-own-property: red',
    'length: 3',
    '-: red',
    ': red',
    'color',
  ])('leaves out the style "%s" and keeps the rest', (style) => {
    show(`${lake}{: style="${style}; width: 50px"}`);
    expect(image().getAttribute('style')).toBe('width: 50px;');
  });

  it('keeps the other attributes, but no event handler, is or ref', () => {
    show(
      `${lake}{: title="me@example.com; a:b" ref="x" key="x" children="x" dangerouslySetInnerHTML="x" is="x-y" onclick="x" onpointerrawupdate="x"}`,
    );
    expect(image().getAttributeNames().sort()).toEqual(['alt', 'src', 'title']);
    expect(image()).toHaveAttribute('title', 'me@example.com; a:b');
  });

  it.each([
    [
      '{: style="color:red"} costs 5\\$ &amp; *more* {x}',
      ' costs 5$ & more {x}',
    ],
    ['{: title="a}b"}, b:c', ', b:c'],
    ['{: style="color:red"', '{: style="color:red"'],
    ['{: title="https://example.com/a"}end', 'end'],
    ['{: title="me@example.com"} end', ' end'],
    ['{: title="&#125;" style="width: 40px;"} after', ' after'],
    ['{: title="a *b"} c* &amp;copy; &copy d', ' c* &copy; &copy d'],
    ["{: .wide #lake width=50 title='x'} end", ' end'],
    ['{: title="a" \n  style="color:red"}\nb', ' b'],
    [
      '{: style="width: 10px"\nTake the next step.\nType a closing brace } to finish.',
      '{: style="width: 10px" Take the next step. Type a closing brace } to finish.',
    ],
    ['{: title="a\n\nNext "b"} c', '{: title="a\nNext "b"} c'],
    ['{: see "a" }', '{: see "a" }'],
    ['{: title="a\n\nNext b"} c', '{: title="a\nNext b"} c'],
  ])('keeps the text behind the list in "%s"', (behind, text) => {
    expect(
      show(`Mail me@example.com ${lake}${behind}`).textContent?.replace(
        /\s+/g,
        ' ',
      ),
    ).toBe(`Mail me@example.com ${text}`.replace(/\s+/g, ' '));
  });
});

describe('the reading of a style', () => {
  it.each([
    ['color: red !important', { color: 'red !important' }],
    ['-webkit-line-clamp: 2', { WebkitLineClamp: '2' }],
    [
      'backgroundColor: red; Max-Width: 1px',
      { backgroundColor: 'red', maxWidth: '1px' },
    ],
    ['cssText: x; length: 3', {}],
    [
      '--Own-name: 1px; width: var(--Own-name)',
      { '--Own-name': '1px', width: 'var(--Own-name)' },
    ],
    ['content: "a;b:c"', { content: '"a;b:c"' }],
    ['color: red; color: blue;', { color: 'blue' }],
    ['__proto__: x; -: x; --: x; css-text: x; set-property: x; a b: x', {}],
    ['', {}],
  ])('reads "%s"', (text, wanted) => {
    expect(readStyle(text)).toEqual(wanted);
  });

  it('knows the names that must not reach an element', () => {
    expect(['ref', 'onClick', 'title', 'is'].filter(isPlainAttribute)).toEqual([
      'title',
    ]);
  });
});
