import '@testing-library/jest-dom';
import { act, fireEvent, renderHook, screen } from '@testing-library/react';
import { ToasterProvider, useToaster } from '../utility/useToaster';

function setup() {
  const { result } = renderHook(useToaster, { wrapper: ToasterProvider });
  return result.current;
}

describe('useToaster', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each(['success', 'info', 'warning', 'error'] as const)(
    'shows a dismissible %s alert in the bottom right',
    (severity) => {
      const show = setup();
      act(() => show({ message: 'Course saved', severity }));

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Course saved');
      expect(
        alert.closest('.MuiSnackbar-anchorOriginBottomRight'),
      ).toBeTruthy();
      expect(alert.className).toMatch(
        new RegExp(`MuiAlert-color${severity}\\b`, 'i'),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('keeps Unicode text and line breaks in plain messages', () => {
    const show = setup();
    const message = 'Quiz passed\nDon’t Panic — you scored 92%';
    act(() => show({ message }));

    const text = screen.getByText('Quiz passed Don’t Panic — you scored 92%');
    expect(text.textContent).toBe(message);
    expect(text).toHaveStyle({ whiteSpace: 'pre-line' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('queues distinct messages in order and ignores active and queued duplicates', () => {
    const show = setup();
    act(() => {
      show({ message: 'First' });
      show({ message: 'Second' });
      show({ message: 'First' });
      show({ message: 'Second' });
    });

    expect(screen.getByRole('alert')).toHaveTextContent('First');
    expect(screen.getByText('2')).toBeInTheDocument();
    fireEvent.click(document.body);
    expect(screen.getByRole('alert')).toHaveTextContent('First');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('alert')).toHaveTextContent('Second');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('gives repeated progress messages their own timeouts when requested', () => {
    jest.useFakeTimers();
    const show = setup();
    const toast = { message: 'Activity complete', preventDuplicate: false };
    act(() => {
      show(toast);
      show({ ...toast, autoHideDuration: 1500 });
    });

    act(() => jest.advanceTimersByTime(4999));
    expect(screen.getByText('2')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1));
    expect(screen.queryByText('2')).not.toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1499));
    expect(screen.getByRole('alert')).toHaveTextContent(toast.message);
    act(() => jest.advanceTimersByTime(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
