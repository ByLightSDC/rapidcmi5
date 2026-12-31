import { Dialog } from '@mui/material';
import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { useSlideFocus } from '@rapid-cmi5/ui/reader';

function Slide({ asks }: { asks: boolean }) {
  const main = useRef<HTMLElement>(null);
  useSlideFocus(0, main);
  return (
    <>
      <main ref={main} tabIndex={-1} />
      <input aria-label="Search" />
      <Dialog open={asks}>
        <input aria-label="Class Id" />
      </Dialog>
    </>
  );
}

describe('A slide that opens', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const open = (asks: boolean, field: string) => {
    render(<Slide asks={asks} />);
    act(() => screen.getByLabelText(field).focus());
    act(() => jest.advanceTimersByTime(1000));
  };

  it('leaves the focus in the field of an open dialog', () => {
    open(true, 'Class Id');
    expect(document.activeElement).toBe(screen.getByLabelText('Class Id'));
  });

  it('takes the focus from a field beside it', () => {
    open(false, 'Search');
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});
