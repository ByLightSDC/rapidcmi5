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
import {
  customRemarkPlugin,
  knownDirectives,
  typedTextPlugin,
} from './CustomPlugIn';
import { remarkKeyboardPlugin } from './KeyboardPlugin';
import { customMarkdownParser } from './MarkDownParser';

type NamedPlugin = { name: string };

// The converter passes a stand-in with the name of the package for each plugin, and gets
// the real one here. So the plugins and their order are those of the product code.
jest.mock('react-markdown', () => {
  const { Markdown, plugins, helpers } = Reflect.get(
    globalThis,
    'realMarkdown',
  );
  const real = (plugin: NamedPlugin | [NamedPlugin, unknown]): unknown => {
    if (Array.isArray(plugin)) return [real(plugin[0]), plugin[1]];
    return typeof plugin === 'function' ? plugin : plugins[plugin.name];
  };
  return {
    __esModule: true,
    Cell: jest.fn(),
    Action: jest.fn(),
    Signal: jest.fn(),
    ...helpers,
    default: (props: Record<string, NamedPlugin[]>) =>
      Markdown({
        ...props,
        remarkPlugins: props['remarkPlugins'].map(real),
        rehypePlugins: props['rehypePlugins'].map(real),
      }),
  };
});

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
      if (typed.includes('\n')) {
        const text = block.firstElementChild;
        expect(text).toHaveStyle({ whiteSpace: 'pre-wrap' });
      }
      expect(after).toHaveTextContent('After');
    }
  });

  // Each one has the text in front of the first line and of the others, and what is left
  // of it, because a tab can reach further than the text of its list item.
  it.each([
    ['> ', '> ', ''],
    ['- ', '  ', ''],
    ['- [ ] A\n\n  ', '  ', ''],
    ['10. ', '    ', ''],
    ['-   ', '    ', ''],
    ['-\t', '\t', ''],
    ['- A\n\n\t', '\t', '  '],
    ['> - ', '>   ', ''],
    ['- > ', '  > ', ''],
    ['- A\n  1. ', '     ', ''],
  ])(
    'shows a block behind %j without the marks around it',
    (first, next, left) => {
      const lines = [
        ':::name',
        '- one',
        '  - two',
        '',
        '> Hi',
        '\tthree',
        ':::',
      ];
      const text = show(first + lines.join(`\n${next}`));
      const shown = Array.from(text.querySelectorAll('span')).pop();
      expect(shown?.textContent).toBe(left + lines.join(`\n${left}`));
    },
  );

  it.each([
    '  :::x\n  - A\n    - y\n  > Hi\n  :::',
    ':::x\n  - A\n    - y\n> Hi\n\tB\n:::',
  ])('keeps the indentation and the marks inside of %j', (typed) => {
    const text = show(`- item\n\n> quote\n\n${typed}\n\nAfter`);
    expect(text.querySelector('span')?.textContent).toBe(typed);
  });

  it.each([
    [':x[first\n  second]', ':x[first\n  second]'],
    ['> A :x[first\n>   second]', ':x[first\n  second]'],
    ['> A :x[first\nsecond]', ':x[first\nsecond]'],
    ['- A :x[first\n    second]', ':x[first\n  second]'],
  ])('keeps the white space of %j', (typed, wanted) => {
    expect(show(typed).textContent).toContain(wanted);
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

  it.each([
    ['Next :x[first\n  second] end', ':x[first\n  second]'],
    ['Text :x[hello\n  there ++A++] now', ':x[hello\n  there ++A++]'],
    ['Note :x[a   b] end', ':x[a   b]'],
    [':x[   *Hi*   ]', ':x[   *Hi*   ]'],
    ['  :::x\n- A\n  - y\n> Hi\n:::', '  :::x\n- A\n  - y\n> Hi\n:::'],
    ['> :::x\n>> Hi\n> :::', ':::x\n> Hi\n:::'],
    ['   :::x\n> Next\n    hi\n   :::', '   :::x\n> Next\n    hi\n   :::'],
  ])(
    'keeps the white space that HTML would collapse in %j',
    (typed, wanted) => {
      const text = show(typed).querySelector('span');
      expect(text?.textContent).toBe(wanted);
      expect(text).toHaveStyle({ whiteSpace: 'pre-wrap' });
    },
  );

  it.each([
    ['++a:b++ and ++Alt++', 'a:b and Alt', ['a:b', 'Alt']],
    [
      '++host:port++ then ++Enter++',
      'host:port then Enter',
      ['host:port', 'Enter'],
    ],
    ['Press ++:wq++ then ++Enter++', 'Press :wq then Enter', [':wq', 'Enter']],
    ['++Alt++ or ++a:b++', 'Alt or a:b', ['Alt', 'a:b']],
    ['++x:y++', 'x:y', ['x:y']],
    ['++x:y++ ++Alt++', 'x:y Alt', ['x:y', 'Alt']],
    ['++Alt++ host:port ++Tab++', 'Alt host:port Tab', ['Alt', 'Tab']],
    ['++Ctrl+a:<b>++', 'Ctrl+a:<b>', ['Ctrl', 'a:<b>']],
    ['++:x[<i> ++A++]++', ':x[<i> ++A++]', [':x[<i> ++A++]']],
  ])('keeps the shortcuts beside a colon in %j', (typed, wanted, keys) => {
    const text = show(typed.replace(/<b>/, '\\<b>'));
    expect(text.textContent).toBe(wanted);
    expect(
      Array.from(text.querySelectorAll('kbd')).map((key) => key.textContent),
    ).toEqual(keys);
  });

  it('stays in the text of a callout, in a list and in a link', () => {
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
  ])(
    'stays in the title %s that the callout plugin makes',
    (title, wanted, keys) => {
      const { Markdown, plugins } = Reflect.get(globalThis, 'realMarkdown');
      const { container } = render(
        <Markdown
          remarkPlugins={[
            customRemarkPlugin,
            remarkAdmonitions,
            plugins['remark-directive'],
            remarkKeyboardPlugin,
          ]}
          rehypePlugins={[typedTextPlugin, plugins['rehype-raw']]}
        >
          {`!!! note ${title}\n\n    Text`}
        </Markdown>,
      );
      const shown = container.querySelector('.admonition-title');
      expect(shown?.textContent).toBe(wanted);
      expect(shown?.querySelectorAll('kbd')).toHaveLength(keys);
    },
  );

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

  it.each([':img{src="x" is="a-b" alt="here"}', ':a[Hi]{is="a-b" href="#x"}'])(
    'takes no is attribute in %j',
    (typed) => {
      const tag = show(typed).querySelector('img, a');
      expect(tag).toBeInTheDocument();
      expect(tag).not.toHaveAttribute('is');
    },
  );

  it.each([
    [':code[hello]', 'hello'],
    [':code[*this*]', '<em>this</em>'],
    ['::code[*hello*]', '<em>hello</em>'],
    [':::code\nhello\n:::', '<p>hello</p>'],
  ])('draws the code tag %j', (typed, inner) => {
    expect(show(typed).querySelector('code')?.innerHTML).toBe(inner);
  });

  it('shows a code block as on a slide, without a line for its end', () => {
    show('```js\nconst a = 1;\nconst b = 2;\n```');
    const block = screen.getByRole('group', { name: 'Code block' });
    const lines = Array.from(block.querySelectorAll('.cm-line'));
    expect(lines.map((line) => line.textContent)).toEqual([
      'const a = 1;',
      'const b = 2;',
    ]);
    expect(block).toHaveTextContent('js');
    expect(block.closest('pre')).toBeNull();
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
    ["font-family: 'A;B'; width: 50px", { width: '50px' }],
    ['color:\\#ff0000', { color: 'rgb(255, 0, 0)' }],
  ])('applies the style "%s"', (style, wanted) => {
    show(`Before ${lake}{: style="${style}"}`);
    expect(styleOf(image(), wanted)).toEqual(wanted);
  });

  it('applies names in the spelling of React to a table', () => {
    show(
      '<table style="backgroundColor: red;maxWidth: 90px;"><tbody><tr><td>1</td></tr></tbody></table>',
    );
    const wanted = { backgroundColor: 'red', maxWidth: '90px' };
    expect(styleOf(screen.getByRole('table'), wanted)).toEqual(wanted);
  });

  // These are the styles with one rule in the slides of test/old-courses.
  it.each([
    'margin: 4px;',
    'background-color: #ffff00',
    'color: #ff9302;',
    'color: #aa0000',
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
    show(`${lake}{: style="${style};width: 50px"}`);
    expect(image().getAttribute('style')).toBe('width: 50px;');
  });

  // A custom property may start with more than two hyphens.
  it.each(['--size', '---size', '----size', '---1'])(
    'passes on the custom property "%s" and the rule that uses it',
    (name) => {
      const style = `${name}: 120px;width: var(${name}, 0px);`;
      show(
        `${lake}{: style="${style}"}\n\n<table style="${style}"><tbody><tr><td>1</td></tr></tbody></table>`,
      );
      for (const element of [image(), screen.getByRole('table')]) {
        expect(element.style.getPropertyValue(name)).toBe('120px');
        expect(element.style.width).toBe(`var(${name}, 0px)`);
      }
    },
  );

  it('keeps the other attributes, but no event handler, is or ref', () => {
    show(
      `${lake}{: title="a:b" ref="x" key="x" children="x" dangerouslySetInnerHTML="x" is="x-y" onclick="x" onpointerrawupdate="x"}`,
    );
    expect(image().getAttributeNames().sort()).toEqual(['alt', 'src', 'title']);
    expect(image()).toHaveAttribute('title', 'a:b');
  });

  // The reading of a list has not changed, also where it is not what an author expects.
  it.each<[string, Record<string, string>, string]>([
    ['{: hidden}', { test: 'hidden' }, ''],
    ['{: hidden} after', { test: 'hidden' }, ''],
    ['{: style="width: 50px;" hidden}', { style: 'width: 50px;' }, ''],
    ['{: style="width: 40px;"}{: hidden}', { style: 'width: 40px;' }, ''],
    ['{: width=50 title="a"}', { width: 'a' }, ''],
    ['{: title=hello}', {}, ''],
    [
      '{: style="width:50px;" title="A \\"B\\""}',
      { style: 'width: 50px;', title: 'A ' },
      '',
    ],
    ['{: style="width: 15px;"\nAnswer = 42 } after', {}, ''],
    [
      '{: title="Find north"}\n{: style="width: 50px;"}',
      { title: 'Find north', style: 'width: 50px;' },
      '',
    ],
    [
      '{: style="width: 60px;" style="width: 20px;"}',
      { style: 'width: 20px;' },
      '',
    ],
    ['{: style="width: 42px;" hidden=false}', { style: 'width: 42px;' }, ''],
    [
      '{: style="width: 50px;" Click [Hint](https://example.org) to calculate {x+y}.',
      {},
      'Hint to calculate {x+y}.',
    ],
    [
      '{: style="width: 50px;" Read **this** then press ++Ctrl++ }.',
      {},
      'this then press Ctrl }.',
    ],
    ['{: title="a *b"} [link](https://example.com) c*', {}, 'b"} link c'],
    ['{: title="Find [north](map.md)"}', {}, 'north"}'],
    ['{: style="width: 5px; height: 6px;"}', { style: 'width: 5px;' }, ''],
  ])('reads the list %j as before', (list, wanted, behind) => {
    expect(show(lake + list).textContent).toBe(behind);
    const read = image()
      .getAttributeNames()
      .filter((name) => name !== 'src' && name !== 'alt')
      .map((name) => [name, image().getAttribute(name)]);
    expect(Object.fromEntries(read)).toEqual(wanted);
  });

  // Markdown reads no tag from a colon that is written as a character reference.
  it.each([
    `${lake}{: style="color:red;"}`,
    `${lake}{: style="width: 5px;color:red;"} after host:port`,
    `${lake}{:style="color:red;"}`,
    `${lake}{: title="a:b" style="float:left;margin:auto;"}`,
    `${lake}{: style="background-image:url(a.png);width: 5px;"}`,
    `${lake}{: style="background:url(https://example.com/a.png);width: 5px;"}`,
    `${lake}{: style="color:red;"}\n{: title="k:v"}`,
    `- x:y ${lake}{: style="color:red;"}\n- b`,
    `| ${lake}{: style="color:red;"} | b:c |\n| - | - |\n| d:e | f |`,
    `me@example.com ${lake}{: title="me@example.com a:b"} x`,
    'A b:a and ++a:b++ **c:d** [e:f](https://example.com)',
  ])('draws %j like the text with its colons written as &#58;', (typed) => {
    const written = typed.replace(/:(?=[a-z])/g, '&#58;');
    expect(written).not.toBe(typed);
    expect(show(typed).innerHTML).toBe(show(written).innerHTML);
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
