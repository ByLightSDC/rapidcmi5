import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { ToolButton, ToolbarButton } from './ToolButton';

it('keeps a full hit area around a small tinted action', () => {
  let clicks = 0;
  render(
    <ToolbarButton
      Icon={Plus}
      label="New"
      size="small"
      variant="tinted"
      onClick={() => clicks++}
    />,
  );
  const button = screen.getByRole('button', { name: 'New' });
  const label = screen.getByText('New');
  expect(button).toHaveStyle({ minHeight: '40px', border: '0px' });
  expect(label).toHaveStyle({ minHeight: '28px', fontSize: '13px' });
  fireEvent.click(button);
  expect(clicks).toBe(1);
});

it('keeps a full target and a small icon in an outline row', () => {
  render(<ToolButton Icon={Plus} label="Add slide" variant="outline" />);
  const button = screen.getByRole('button', { name: 'Add slide' });
  expect(button).toHaveStyle({ minHeight: '40px', minWidth: '40px' });
  expect(button.querySelector('svg')).toHaveAttribute('width', '16');
});
