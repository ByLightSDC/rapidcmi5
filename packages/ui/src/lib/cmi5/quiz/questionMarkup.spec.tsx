import '@testing-library/jest-dom';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type QuizContent,
} from '@rapid-cmi5/cmi5-build-common';
import MarkdownImage from '../markdown/MarkdownImage';
import { parseStyleString } from '../markdown/MarkDownParser';
import { AuQuiz } from './Quiz';

type MockTags = Record<string, ComponentType | undefined>;

// Jest cannot load the Markdown packages. This stand-in reads a question that is
// written as HTML and hands each element to its component as the real package does:
// the attributes as text on the node, and the style also as an object in the props.
const mockToNodes = (parent: Element, tags: MockTags): ReactNode[] =>
  Array.from(parent.childNodes).map((child, key) => {
    if (!(child instanceof HTMLElement)) return child.textContent;
    const { style, localName } = child;
    const props = {
      key,
      className: child.getAttribute('class') ?? undefined,
      style: child.hasAttribute('style')
        ? Object.fromEntries(
            Array.from(style).map((name) => [
              name,
              style.getPropertyValue(name),
            ]),
          )
        : undefined,
    };
    const properties = Object.fromEntries(
      Array.from(child.attributes).map(({ name, value }) => [name, value]),
    );
    const children = mockToNodes(child, tags);
    const component = tags[localName];
    return component
      ? createElement(
          component,
          { ...props, node: { properties } } as object,
          ...children,
        )
      : createElement(localName, props, ...children);
  });

const mockMarkdown = (html: string, tags: MockTags) =>
  mockToNodes(new DOMParser().parseFromString(html, 'text/html').body, tags);

// The shared preset gives all these packages and the store of the editor one mock.
jest.mock('react-markdown', () => ({
  __esModule: true,
  Cell: jest.fn(),
  Action: jest.fn(),
  Signal: jest.fn(),
  default: (props: { children: string; components: MockTags }) =>
    mockMarkdown(props.children, props.components),
}));

/** What the callout plugin makes of `??? note "Title"`, or of `???+` when it starts open. */
const collapsible = (title: string, text: string, startsOpen = false) =>
  `<div class="collapsible${startsOpen ? ' defaultOpen' : ''} note"><p class="collapsible-title">${title}</p><p>${text}</p></div>`;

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

  it('opens apart from the other block of the question', () => {
    showQuiz(collapsible('First', 'One.') + collapsible('Second', 'Two.'));
    fireEvent.click(title('Second'));
    expect([isOpen('First'), isOpen('Second')]).toEqual(['false', 'true']);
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
    showQuiz('Which lake?<div class="toc-container"><p>Lakes</p></div>');
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });
});

describe('a style in a quiz question', () => {
  const red = 'rgb(255, 0, 0)';
  const colourOf = (element: Element | null) =>
    element && getComputedStyle(element).color;

  it.each(['color: red', 'color: red;', 'margin: 1px; color: red'])(
    'is applied to a table with "%s"',
    (style) => {
      showQuiz(
        `<table style="${style}"><tbody><tr><td>Como</td></tr></tbody></table>`,
      );
      expect(colourOf(screen.getByRole('table'))).toBe(red);
    },
  );

  it.each(['', ' ', ';', 'color', 'color;', 'wide; color', '{{', ': red'])(
    'is ignored on a table when it reads "%s"',
    (style) => {
      showQuiz(
        `<table style="${style}"><tbody><tr><td>Como</td></tr></tbody></table>`,
      );
      expect(screen.getByRole('table')).toHaveTextContent('Como');
    },
  );

  it('is applied to a column, a button and a text effect', () => {
    const { container } = showQuiz(
      '<table><colgroup><col style="color: red"></colgroup></table>' +
        '<button style="color: red">Press</button>' +
        '<fx style="color: red">deep</fx>',
    );
    expect(colourOf(container.querySelector('col'))).toBe(red);
    expect(colourOf(screen.getByRole('button', { name: 'Press' }))).toBe(red);
    expect(colourOf(screen.getByText('deep'))).toBe(red);
  });
});

describe('the attribute list of an image', () => {
  const show = (moreAttributes: string) => {
    render(
      <MarkdownImage
        alt="Lake"
        src="lake.png"
        node={{ properties: {} }}
        moreAttributes={moreAttributes}
        parseStyleString={parseStyleString}
      />,
    );
    return screen.getByRole('img', { name: 'Lake' });
  };

  it.each([
    'width: 200px',
    'width:200px;',
    'color: red; margin: 1px; width: 200px',
  ])('applies the style "%s"', (style) => {
    expect(show(`{: style="${style}"}`).style.width).toBe('200px');
  });

  it.each(['width', 'width;', 'wide; width'])(
    'ignores the style "%s" and keeps the other attributes',
    (style) => {
      const image = show(`{: style="${style}" title="Deep"}`);
      expect(image).toHaveAttribute('title', 'Deep');
      expect(image.style).toHaveLength(0);
    },
  );
});
