import { render, screen } from '@testing-library/react';
import anime from 'animejs/lib/anime';
import { customMarkdownParser } from '../MarkDownParser';
import MDAnimation from './MDAnimation';

jest.mock('animejs/lib/anime', () => ({
  __esModule: true,
  default: jest.fn(() => ({ finished: Promise.resolve() })),
}));

// Some bundlers hand over all exports of this package in the place of its default one.
jest.mock('react-player', () => ({
  __esModule: true,
  default: {
    __esModule: true,
    default: ({ url }: { url: string }) => <div>Film {url}</div>,
  },
}));

// The test page cannot tell what is in view.
beforeAll(() => {
  Object.assign(globalThis, {
    IntersectionObserver: class {
      observe = jest.fn();
      unobserve = jest.fn();
    },
  });
});

it('moves each animated text by itself', () => {
  render(
    <>
      <MDAnimation translateX="10">First</MDAnimation>
      <MDAnimation translateX="20">Second</MDAnimation>
    </>,
  );

  const moved = jest.mocked(anime).mock.calls.map(([settings]) => {
    const target = String(settings?.targets);
    return [
      settings?.['translateX'],
      Array.from(document.querySelectorAll(target), (item) => item.textContent),
    ];
  });
  expect(moved).toContainEqual(['10', ['First']]);
  expect(moved).toContainEqual(['20', ['Second']]);
  expect(moved.every(([, texts]) => texts?.length === 1)).toBe(true);
});

it('shows a player for a film link when the bundler gives the whole package', () => {
  const { a: Link } = customMarkdownParser();
  render(<Link href="https://www.youtube.com/watch?v=example">Film</Link>);

  expect(screen.getByText(/^Film https/)).toBeTruthy();
});
