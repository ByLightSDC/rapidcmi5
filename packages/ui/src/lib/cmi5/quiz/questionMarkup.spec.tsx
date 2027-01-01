/** @jest-environment ./src/realMarkdownEnvironment.js */
import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type QuizContent,
} from '@rapid-cmi5/cmi5-build-common';
import anime from 'animejs/lib/anime';
import { lightTheme } from '../../styles/muiTheme';
import { AuQuiz } from './Quiz';

// The real library plays, and the test sees what it was asked for.
jest.mock('animejs/lib/anime', () => ({
  __esModule: true,
  default: jest.fn(jest.requireActual<typeof anime>('animejs/lib/anime')),
}));

type NamedPlugin = { name: string };

// The converter passes a stand-in with the name of the package for each plugin, and gets
// the real one here.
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

const collapsible = (title: string, text: string, startsOpen = false) =>
  `\n\n${startsOpen ? '???+' : '???'} note "${title}"\n\n    ${text}\n`;

const quizOf = (...questions: string[]): QuizContent => ({
  cmi5QuizId: 'lake',
  passingScore: 80,
  moveOnCriteria: MoveOnCriteriaEnum.Completed,
  questions: questions.map((question) => ({
    question,
    cmi5QuestionId: 'question',
    type: QuestionResponse.FreeResponse,
    typeAttributes: { correctAnswer: 'Como', grading: QuestionGrading.Exact },
  })),
});

const showQuiz = (...questions: string[]) =>
  render(<AuQuiz auProps={{}} content={quizOf(...questions)} />);

const title = (name: string) => screen.getByRole('button', { name });
const isOpen = (name: string) => title(name).getAttribute('aria-expanded');
const previous = 0;
const next = 1;
const goTo = (way: number) =>
  fireEvent.click(screen.getAllByTestId('minor-button')[way]);

const answer = () => {
  fireEvent.change(screen.getByPlaceholderText('Your Answer...'), {
    target: { value: 'Como' },
  });
  // The question itself may hold a button with the same name.
  const submit = screen.getAllByRole('button', { name: 'Submit' }).at(-1);
  expect(submit).toBeDefined();
  if (submit) fireEvent.click(submit);
  expect(
    screen.getByRole('button', { name: 'Review Answers' }),
  ).toBeInTheDocument();
};

// The test environment has no layout, so nothing is ever in or out of view.
beforeAll(() => {
  Object.defineProperty(window, 'IntersectionObserver', {
    value: class {
      observe = jest.fn();
      unobserve = jest.fn();
      disconnect = jest.fn();
    },
  });
});

describe('a block that opens in a quiz question', () => {
  it.each([
    ['closed', false],
    ['open', true],
  ])(
    'starts %s and follows the mouse and the keyboard',
    async (_name, start) => {
      const user = userEvent.setup();
      showQuiz(`Which lake?${collapsible('Hint', 'It is deep.', start)}`);
      expect(isOpen('Hint')).toBe(String(start));

      await user.click(title('Hint'));
      expect(isOpen('Hint')).toBe(String(!start));

      title('Hint').focus();
      await user.keyboard('{Enter}');
      expect(isOpen('Hint')).toBe(String(start));
      await user.keyboard(' ');
      expect(isOpen('Hint')).toBe(String(!start));
    },
  );

  it('opens and closes apart from the other block of the question', () => {
    showQuiz(collapsible('First', 'One.') + collapsible('Second', 'Two.'));
    const both = () => [isOpen('First'), isOpen('Second')];
    fireEvent.click(title('First'));
    expect(both()).toEqual(['true', 'false']);
    fireEvent.click(title('Second'));
    expect(both()).toEqual(['true', 'true']);
    fireEvent.click(title('First'));
    expect(both()).toEqual(['false', 'true']);
  });

  it('stays the same open block while the learner types an answer', () => {
    showQuiz(collapsible('Hint', 'It is deep.'));
    const before = title('Hint');
    fireEvent.click(before);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'C' } });
    expect(title('Hint')).toBe(before);
    expect(isOpen('Hint')).toBe('true');
  });

  it.each([
    ['another text', collapsible('Hint', 'It is long.')],
    ['the same text', collapsible('Hint', 'It is deep.')],
  ])('does not open the block of a question with %s', (_name, second) => {
    showQuiz(collapsible('Hint', 'It is deep.'), second);
    fireEvent.click(title('Hint'));
    goTo(next);
    expect(isOpen('Hint')).toBe('false');
  });

  it('starts as its author asked after a question whose block starts open', () => {
    showQuiz(
      collapsible('Hint', 'It is deep.', true),
      collapsible('Hint', 'It is long.'),
    );
    goTo(next);
    expect(isOpen('Hint')).toBe('false');
    goTo(previous);
    expect(isOpen('Hint')).toBe('true');
  });

  it('names its content after its own title when a slide has two quizzes', () => {
    render(
      <>
        <AuQuiz
          auProps={{}}
          content={quizOf(collapsible('First', 'One.', true))}
        />
        <AuQuiz
          auProps={{}}
          content={quizOf(collapsible('Second', 'Two.', true))}
        />
      </>,
    );
    expect(screen.getByRole('region', { name: 'First' })).toHaveTextContent(
      'One.',
    );
    expect(screen.getByRole('region', { name: 'Second' })).toHaveTextContent(
      'Two.',
    );
  });

  it('may be a table of contents', () => {
    showQuiz('Which lake?\n\n<div class="toc-container"><p>Lakes</p></div>');
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });
});

describe('two tables of contents in a quiz question', () => {
  const contents = (lake: string) =>
    `<div class="toc-container"><a class="toc-link" href="#${lake}">${lake}</a></div>`;
  const first = 'Table of Contents';
  const second = 'Table of Contents 2';
  const both = () => [isOpen(first), isOpen(second)];
  beforeEach(() => {
    showQuiz(`Which lake?\n\n${contents('Como')}\n\n${contents('Garda')}`);
  });

  it('open and close apart from each other', async () => {
    const user = userEvent.setup();
    expect(both()).toEqual(['false', 'false']);
    title(first).focus();
    await user.keyboard('{Enter}');
    expect(both()).toEqual(['true', 'false']);
    await user.click(title(second));
    expect(both()).toEqual(['true', 'true']);
    await user.click(title(first));
    expect(both()).toEqual(['false', 'true']);
  });

  it('close only the one whose link the learner follows', () => {
    fireEvent.click(title(first));
    fireEvent.click(title(second));
    fireEvent.click(screen.getByRole('link', { name: 'Garda' }));
    expect(both()).toEqual(['true', 'false']);
  });

  it('take a place of their own in the text', () => {
    for (const name of [first, second]) {
      const block = title(name).closest('.MuiAccordion-root');
      expect(block).not.toBeNull();
      expect(block && getComputedStyle(block).position).not.toBe('absolute');
      const side = () => block && getComputedStyle(block).marginLeft;
      expect(side()).toBe('auto');
      fireEvent.click(title(name));
      expect(side()).toBe('auto');
    }
  });
});

describe('a table of contents inside another one', () => {
  const outer = 'Table of Contents';
  const inner = 'Table of Contents 2';
  const last = 'Table of Contents 3';
  const link = (lake: string) =>
    `<a class="toc-link" href="#${lake}">${lake}</a>`;
  const list = (inside: string) => `<div class="toc-container">${inside}</div>`;
  beforeEach(() => {
    showQuiz(
      `Which lake?\n\n${list(link('Como') + list(link('Garda')))}\n\n${list(link('Iseo'))}`,
    );
    fireEvent.click(title(outer));
  });

  it('stays closed when only the outer one is opened again', () => {
    expect(isOpen(inner)).toBe('false');
    fireEvent.click(title(outer));
    fireEvent.click(title(outer));
    expect([isOpen(outer), isOpen(inner), isOpen(last)]).toEqual([
      'true',
      'false',
      'false',
    ]);
  });

  it('is still open when the learner left it open', () => {
    fireEvent.click(title(inner));
    fireEvent.click(title(outer));
    expect(screen.queryByRole('button', { name: inner })).toBeNull();
    fireEvent.click(title(outer));
    expect(isOpen(inner)).toBe('true');
    expect(isOpen(last)).toBe('false');
  });

  it('is the only one that closes when the learner follows its link', () => {
    fireEvent.click(title(inner));
    fireEvent.click(screen.getByRole('link', { name: 'Garda' }));
    expect([isOpen(outer), isOpen(inner)]).toEqual(['true', 'false']);
    fireEvent.click(title(inner));
    fireEvent.click(screen.getByRole('link', { name: 'Como' }));
    expect(isOpen(outer)).toBe('false');
  });
});

it('a text effect in a table of contents waits until the learner can see its text', () => {
  showQuiz(
    'Which one?\n\n<div class="toc-container"><fx type="box">Lake</fx></div>',
  );
  expect(screen.queryByText('Lake')).not.toBeInTheDocument();
  fireEvent.click(title('Table of Contents'));
  expect(screen.getByText('Lake')).toBeVisible();
  fireEvent.click(title('Table of Contents'));
  expect(screen.getByText('Lake')).not.toBeVisible();
});

it('a note inside a table of contents opens apart from the note before it', () => {
  showQuiz(
    `${collapsible('First', 'One.')}\n<div class="toc-container">\n${collapsible('Second', 'Two.')}\n</div>`,
  );
  const contents = 'Table of Contents';
  fireEvent.click(title('First'));
  fireEvent.click(title(contents));
  expect(isOpen('Second')).toBe('false');
  fireEvent.click(title(contents));
  fireEvent.click(title(contents));
  expect([isOpen('First'), isOpen('Second')]).toEqual(['true', 'false']);
});

describe('an animation in a quiz question', () => {
  const showLake = (settings: string) =>
    showQuiz(`Which one?\n\n:animate[Lake]{${settings}}`);
  const moved = () => screen.getByText('Lake').style.transform;

  const play = jest.mocked(anime).getMockImplementation();

  beforeEach(() => {
    jest.mocked(anime).mockClear().mockImplementation(play);
  });

  it.each([
    'linear',
    'easeOutElastic(1, .5)',
    'cubicBezier(.5, .05, .1, .3)',
    'spring(1, 80, 10, 0)',
  ])('plays with the easing "%s", and the learner can answer', (easing) => {
    showLake(`translateX="50" easing="${easing}"`);
    expect(anime).toHaveBeenCalledWith(expect.objectContaining({ easing }));
    expect(moved()).toBe('translateX(0px)');
    answer();
  });

  it.each([
    'easing="ease-in"',
    'easing="linear, linear"',
    'easing="cubicBezier(2, 0, 0, 1)"',
    'easing=""',
    'keyframes="50"',
  ])('stays still with %s, and the learner can answer', (setting) => {
    showLake(`translateX="50" ${setting}`);
    expect(moved()).toBe('');
    answer();
  });

  // The library looks for the end of such a spring without ever finding it.
  it.each(['spring(mass, 80)', ' spring(a), linear', 'spring()(a)'])(
    'does not hand the easing "%s" to the library',
    (easing) => {
      jest.mocked(anime).mockImplementation(() => {
        throw new Error('This would never end.');
      });
      showLake(`translateX="50" easing="${easing}"`);
      expect(anime).not.toHaveBeenCalled();
      answer();
    },
  );

  it('goes on to its end when a text stands where the library calls a function', async () => {
    showLake(
      'translateX="50" duration="20" begin="1s" update="x" complete="y"',
    );
    await waitFor(() => expect(moved()).toBe('translateX(50px)'));
    answer();
  });

  it('still reads a list of values', () => {
    showLake('translateX="10, 50" color="rgb(1, 2, 3)"');
    expect(anime).toHaveBeenCalledWith(
      expect.objectContaining({
        translateX: ['10', '50'],
        color: 'rgb(1, 2, 3)',
      }),
    );
  });
});

describe('a style in a quiz question', () => {
  // Each of these reaches React in a way of its own.
  const styled: [string, (style: string) => string, string][] = [
    [
      'a table',
      (style) =>
        `<table style="${style}"><tbody><tr><td>Como</td></tr></tbody></table>`,
      'table',
    ],
    [
      'a column',
      (style) =>
        `<table style="margin: 0"><colgroup><col style="${style}"></colgroup></table>`,
      'col',
    ],
    [
      'a cell',
      (style) =>
        `<table><tbody><tr><td style="${style}">Como</td></tr></tbody></table>`,
      'td',
    ],
    ['a paragraph', (style) => `<p id="own" style="${style}">Como</p>`, '#own'],
    [
      'a made-up tag',
      (style) => `<my-tag style="${style}">Como</my-tag>`,
      'my-tag',
    ],
    [
      'a division',
      (style) => `<div class="own" style="${style}">Como</div>`,
      '.own',
    ],
    ['an image', (style) => `<img alt="Lake" style="${style}">`, 'img'],
    [
      'a button',
      (style) => `<button id="own" style="${style}">Como</button>`,
      '#own',
    ],
    ['a text effect', (style) => `<fx style="${style}">Como</fx>`, 'effect'],
    ['a :div tag', (style) => `:div[Como]{.own style="${style}"}`, '.own'],
    ['an :img tag', (style) => `:img{alt="Lake" style="${style}"}`, 'img'],
    ['a :table tag', (style) => `::table[Como]{style="${style}"}`, 'table'],
  ];
  const show = (markup: string, selector: string) => {
    const { container } = showQuiz(`Which lake?\n\n${markup}`);
    return selector === 'effect'
      ? screen.getByText('Como')
      : container.querySelector<HTMLElement>(selector);
  };

  describe.each(styled)('on %s', (_name, markup, selector) => {
    const all = markup === styled[0][1];
    it.each(
      all
        ? ['color: red', 'color: red;', 'margin: 1px; COLOR: red']
        : ['color: red'],
    )('is applied when it reads "%s"', (style) => {
      expect(show(markup(style), selector)?.style.color).toBe('red');
    });

    it.each(
      all
        ? [
            '',
            ' ',
            ';',
            'color',
            'wide; color',
            '{{',
            ': red',
            '0: bad',
            'has-own-property: red',
            'hasOwnProperty: red',
            'length: 3',
            'parent-rule: red',
            'set-property: red; --own: red',
          ]
        : ['length: 3'],
    )('never stops the lesson when it reads "%s"', (style) => {
      expect(show(markup(style), selector)).toBeInTheDocument();
      expect(screen.getByRole('textbox')).toBeInTheDocument();
    });

    if (!all) return;
    it('keeps the rules around one that is left out', () => {
      const element = show(
        markup('margin: 1px; 0: bad; length: 3; color: red'),
        selector,
      );
      expect(element?.style.margin).toBe('1px');
      expect(element?.style.color).toBe('red');
    });

    it('keeps the name of a custom property', () => {
      const element = show(markup('--A: red; color: var(--A)'), selector);
      expect(element?.style.getPropertyValue('--A')).toBe('red');
      expect(element?.style.color).toBe('var(--A)');
    });
  });

  it('may hold a comment and the sign of a colour with a backslash', () => {
    const element = show(
      '<p id="own" style="/* a; b */ color: \\#ff0000; /* c: d */ margin: 1px">Como</p>',
      '#own',
    );
    expect(element?.style.color).toBe('rgb(255, 0, 0)');
    expect(element?.style.margin).toBe('1px');
  });

  it('keeps the size of the parts of a formula', () => {
    const { container } = showQuiz('What is $x^2$?');
    const strut = container.querySelector<HTMLElement>('.katex .strut');
    expect(strut?.style.height).toMatch(/em$/);
  });
});

describe('the attributes of HTML in a quiz question', () => {
  const lake = () => screen.getByText('Lake');

  it.each([
    '<p ATTRIBUTES>Lake</p>',
    '<my-tag ATTRIBUTES>Lake</my-tag>',
    '<button ATTRIBUTES>Lake</button>',
    '<fx ATTRIBUTES>Lake</fx>',
    '<a href="#lake" ATTRIBUTES>Lake</a>',
    '<table style="margin: 0" ATTRIBUTES><tbody><tr><td>Lake</td></tr></tbody></table>',
    ':::div{ATTRIBUTES}\nLake\n:::',
  ])('leave out event handlers, srcdoc, is and ref in %j', (markup) => {
    const { container } = showQuiz(
      `Which one?\n\n${markup.replace(
        'ATTRIBUTES',
        'onclick="x" OnFocus="x" onanimationstart="x" onown="x" is="x-y" IS="x-y" ref="x" key="x" srcdoc="x" as="x" component="x" pretag="x" codetag="x" innerhtml="x" outerhtml="x"',
      )}`,
    );
    expect(lake()).toBeInTheDocument();
    const names = Array.from(container.querySelectorAll('.max-w-none *'))
      .flatMap((element) => element.getAttributeNames())
      .filter((name) =>
        /^(on.*|is|ref|key|srcdoc|as|component|pretag|codetag|innerhtml|outerhtml)$/i.test(
          name,
        ),
      );
    expect(names).toEqual([]);
  });

  it.each([
    '<button component="em" as="em" pretag="em">Lake</button>',
    ':button[Lake]{LinkComponent="em" href="#x"}',
  ])('do not choose another element in %j', (markup) => {
    const { container } = showQuiz(`Which one?\n\n${markup}`);
    expect(container.querySelector('em')).toBeNull();
    expect(screen.getByText(/Lake/)).toBeInTheDocument();
  });

  it.each([
    '<a href="ADDRESS">Lake</a>',
    ':a[Lake]{HREF="ADDRESS"}',
    '<button href="ADDRESS">Lake</button>',
    ':button[Lake]{href="ADDRESS"}',
    '<svg><a xlink:href="ADDRESS"><text>Lake</text></a></svg>',
    '<svg><a href="#x"><set attributeName="href" to="ADDRESS"></set><text>Lake</text></a></svg>',
  ])('hold only addresses that a link may have in %j', (markup) => {
    const linksOf = (address: string) => {
      const { container, unmount } = showQuiz(
        `Which one?\n\n${markup.replace('ADDRESS', address)}`,
      );
      expect(lake()).toBeInTheDocument();
      const html = container.innerHTML;
      unmount();
      return html;
    };
    expect(linksOf('other:lake')).not.toContain('other:lake');
    expect(linksOf('https://example.com/a:b')).toContain(
      'https://example.com/a:b',
    );
  });

  it('give an animation no address and no content', async () => {
    showQuiz(
      'Which one?\n\n:animate[Lake]{translateX="300" href="#a" src="a" innerHTML="Como" xlink:href="#a" to="#a" protocol="a"}',
    );
    await waitFor(() => expect(anime).toHaveBeenCalled());
    expect(anime).toHaveBeenCalledWith({
      targets: expect.any(String),
      translateX: '300',
    });
  });

  it.each(['<button action="x">Lake</button>', ':button[Lake]{action="x"}'])(
    'leave out the action of a button in %j',
    (markup) => {
      showQuiz(`Which one?\n\n${markup}`);
      expect(screen.getByRole('button', { name: 'Lake' })).toBeInTheDocument();
    },
  );

  it('leave out children on a tag that can have none', () => {
    const { container } = showQuiz('Which one? <br children="x"> <hr is="x">');
    expect(container.querySelector('br')).toBeInTheDocument();
  });

  it('leave out srcdoc and keep the other attributes of a frame', () => {
    const { container } = showQuiz(
      'Which one?\n\n<iframe src="https://example.com/lake" title="Lake" width="300" allowfullscreen srcdoc="Como"></iframe>',
    );
    const frame = container.querySelector('iframe');
    expect(frame?.getAttributeNames().sort()).toEqual([
      'allowfullscreen',
      'src',
      'title',
      'width',
    ]);
    expect(frame).toHaveAttribute('src', 'https://example.com/lake');
  });

  it('stay when they are plain', () => {
    showQuiz(
      'Which one?\n\n<p id="own" class="big wide" title="Deep" data-on="1" aria-label="A lake" lang="it">Lake</p>',
    );
    expect(lake().getAttributeNames().sort()).toEqual([
      'aria-label',
      'class',
      'data-on',
      'id',
      'lang',
      'title',
    ]);
  });
});

describe('the elements of HTML in a quiz question', () => {
  it.each([
    '<svg><script>Como</script><text>Lake</text></svg>',
    '<svg><g><SCRIPT href="lake.js"></SCRIPT></g><text>Lake</text></svg>',
    '<div><svg><svg:script>Como</svg:script><text>Lake</text></svg></div>',
    '<div><svg><a href="#x"><x:animate values="#y"></x:animate><text>Lake</text></a></svg></div>',
    '<p><script>Como</script><script>Como</script>Lake</p>',
  ])('are drawn without scripts in %j', (markup) => {
    const { container } = showQuiz(`Which one?\n\n${markup}`);
    expect(screen.getByText('Lake')).toBeInTheDocument();
    const names = Array.from(container.querySelectorAll('.max-w-none *')).map(
      (element) => element.localName,
    );
    expect(names.filter((name) => /script|animate/.test(name))).toEqual([]);
    expect(screen.queryByText('Como')).toBeNull();
  });

  it.each(['', '<svg/>', '<math/>'])(
    'keeps block content in an ordinary template hidden after "%s"',
    (prefix) => {
      const { container } = showQuiz(
        `Before ${prefix}<template><div>Hidden</div></template> After`,
      );
      expect(container).toHaveTextContent('Before After');
      expect(container).not.toHaveTextContent('Hidden');
    },
  );

  it('keeps text after an ordinary template with an unclosed div', () => {
    const { container } = showQuiz(
      '<div><template><div>Hidden</template>Rest</div>\n\nNext paragraph.',
    );
    expect(container).not.toHaveTextContent('Hidden');
    expect(screen.getByText('Rest')).toBeInTheDocument();
    expect(screen.getByText('Next paragraph.')).toBeInTheDocument();
  });

  it.each(['svg', 'math'])(
    'keep the question around a template inside %s',
    (tag) => {
      showQuiz(
        `Which lake?\n\n<${tag}><template>Hidden</template></${tag}>\n\nIn Italy.`,
      );
      expect(screen.getByText('Which lake?')).toBeInTheDocument();
      expect(screen.getByText('In Italy.')).toBeInTheDocument();
      expect(screen.queryByText('Hidden')).toBeNull();
      answer();
    },
  );

  it('keep their text when their name is also one of every object', () => {
    showQuiz('Which one?\n\n<constructor title="Own">Lake</constructor>');
    expect(screen.getByTitle('Own')).toHaveTextContent('Lake');
  });

  it('stay when they only have a prefix', () => {
    showQuiz('Which one?\n\n<div><o:p>Lake</o:p></div>');
    expect(screen.getByText('Lake')).toBeInTheDocument();
  });
});

describe('a form field in the text of a quiz question', () => {
  it.each(['file', 'FILE', 'File'])(
    'that takes a file starts empty with the type "%s", and the learner can answer',
    (type) => {
      const { container } = showQuiz(
        `Which lake?\n\n<input type="${type}" title="Map" VALUE="lake.jpg">`,
      );
      expect(screen.getByTitle('Map')).toHaveValue('');
      expect(container.querySelector('input[value]')).toBeNull();
      answer();
    },
  );

  it.each([
    ['<input title="Own" value="Como">', 'Como'],
    ['<input type="hidden" title="Own" value="Como">', 'Como'],
    ['<input type="range" title="Own" value="20">', '20'],
    ['<textarea title="Own">Como</textarea>', 'Como'],
    [
      '<select title="Own" value="b"><option value="a">A</option><option value="b">B</option></select>',
      'b',
    ],
  ])('keeps its first value in %j', (markup, value) => {
    showQuiz(`Which lake?\n\n${markup}`);
    expect(screen.getByTitle<HTMLInputElement>('Own').value).toBe(value);
    answer();
  });

  // None of these is a field in a drawing or a formula, whatever its name says.
  it.each([
    '<svg><select value="a"><option>A</option></select></svg>',
    '<svg><g><input value="a">A</input></g></svg>',
    '<math><mi><select value="a"></select></mi></math>',
    '<math><textarea><mi>x</mi>A</textarea></math>',
  ])('never stops the lesson in %j', (markup) => {
    showQuiz(`Which lake?\n\n${markup}`);
    answer();
  });

  it('works inside the part of a drawing that is HTML', () => {
    showQuiz(
      'Which lake?\n\n<svg><foreignObject><select title="Own" value="b"><option value="a">A</option><option value="b">B</option></select></foreignObject></svg>',
    );
    expect(screen.getByTitle('Own')).toHaveValue('b');
    answer();
  });

  it('may be an old menu item with a text', () => {
    showQuiz(
      'Which lake?\n\n<menu><menuitem title="Own">Como</menuitem></menu>',
    );
    expect(screen.getByTitle('Own')).toHaveTextContent('Como');
    answer();
  });
});

// The component behind each of these expects something else than a text.
it.each([
  '<button theme="dark">Lake</button>',
  ':button[Lake]{theme="dark"}',
  ':button[Lake]{ownerState="dark"}',
  ':fx[Lake]{getAnnotationObject="x"}',
  ':fx[Lake]{customElement="1"}',
  '<code renderer="x">Lake\nPo</code>',
])('a setting that is no text never stops the lesson in %j', (markup) => {
  render(
    <ThemeProvider theme={lightTheme}>
      <AuQuiz auProps={{}} content={quizOf(`Which one?\n\n${markup}`)} />
    </ThemeProvider>,
  );
  expect(screen.getByText(/Lake/)).toBeInTheDocument();
  answer();
});

it('shows examples of tags without losing working markup in the same question', () => {
  const { container } = showQuiz(
    'Where is <title> used? <b> or <unknown>? <b>Bold</b> and `<code>`.' +
      '\n\n<fx type="box">Lake</fx>\n\n<title>Example</title>',
  );
  expect(container).toHaveTextContent(
    'Where is <title> used? <b> or <unknown>? Bold and <code>.',
  );
  expect(container.querySelector('b')).toHaveTextContent('Bold');
  expect(container).toHaveTextContent('<title>Example</title>');
  expect(screen.getByText('Lake')).toBeVisible();
});

it.each([
  [
    'a table with Markdown in its cells',
    '<table>\n<tr>\n<td>\n\n**Deep**\n\n</td>\n</tr>\n</table>\n\nWhich lake?',
    'table strong',
  ],
  [
    'a list with Markdown in its items',
    '<ul>\n<li>\n\n**Deep**\n\n</li>\n</ul>',
    'ul > li strong',
  ],
  ['a centred line', 'See <center>Lake</center> now', 'center'],
  ['struck text', 'See <strike>Lake</strike> now', 'strike'],
])('keeps %s in a formatted question', (_name, text, selector) => {
  const { container } = showQuiz(text);
  expect(container.querySelector(selector)).not.toBeNull();
  expect(container.textContent).not.toMatch(/<\/?\w+>/);
});

it('shows tags that only have a partner on another line', () => {
  const { container } = showQuiz('What is <b>?\nWhat is </b>?');
  expect(container).toHaveTextContent('What is <b>? What is </b>?');
});

it.each([
  ['What does <!DOCTYPE html> do?', '<!DOCTYPE html>'],
  ['What does <?php echo 1; ?> print?', '<?php echo 1; ?>'],
  ['<p>Where is <title> used?</p>\n\nRest', 'Where is <title> used?'],
  ['What does <img> need?', '<img>'],
  ['<!-- comment -->', '<!-- comment -->'],
])('shows literal examples in %s', (markup, expected) => {
  expect(showQuiz(markup).container).toHaveTextContent(expected);
});

it.each([
  '<style>p { color: red }</style>Lake',
  'See <style id="example">p { color: red }</style>Lake',
  'See <script>hidden()</script>Lake',
])('leaves out the code in %s', (markup) => {
  const { container } = showQuiz(markup);
  expect(container).toHaveTextContent('Lake');
  expect(container).not.toHaveTextContent(/color|hidden\(\)|<style>|<script>/);
  expect(container.querySelector('script,style#example')).toBeNull();
});
