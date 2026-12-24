/** @jest-environment ./src/realMarkdownEnvironment.js */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type QuizContent,
} from '@rapid-cmi5/cmi5-build-common';
import { AuQuiz } from './Quiz';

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
    it.each(['color: red', 'color: red;', 'margin: 1px; COLOR: red'])(
      'is applied when it reads "%s"',
      (style) => {
        expect(show(markup(style), selector)?.style.color).toBe('red');
      },
    );

    it.each([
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
    ])('never stops the lesson when it reads "%s"', (style) => {
      expect(show(markup(style), selector)).toBeInTheDocument();
      expect(screen.getByRole('textbox')).toBeInTheDocument();
    });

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
