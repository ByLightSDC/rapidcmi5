import { act, render, screen } from '@testing-library/react';
import { ProjectLoadingOverlay } from './LoadingOverlay';

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

const tick = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

it.each([
  ['Bay', 'Opening Bay…'],
  [undefined, 'Opening the project…'],
] as const)('names the project when opening %s', (projectName, message) => {
  render(<ProjectLoadingOverlay projectName={projectName} />);
  tick(300);
  expect(screen.getByRole('dialog', { name: message })).toBe(
    document.activeElement,
  );
  expect(screen.getByText(message)).toBeTruthy();
});

it('skips short waits and gives a slow connection hint only after eight seconds', () => {
  const hint = 'Still working. A slow connection can take longer.';
  const waiting = <ProjectLoadingOverlay />;
  const { rerender } = render(waiting);
  tick(299);
  expect(screen.queryByText(/Opening/)).toBeNull();
  rerender(<></>);
  tick(8100);
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(waiting);
  tick(300);
  expect(screen.getByText('Opening the project…')).toBeTruthy();
  tick(7699);
  expect(screen.queryByText(hint)).toBeNull();
  tick(1);
  expect(screen.getByText(hint)).toBeTruthy();
  rerender(<></>);
  expect(screen.queryByText(hint)).toBeNull();
});
