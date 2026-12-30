import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { Pencil, Trash2 } from 'lucide-react';
import { EditorIcon } from './EditorIcon';

it('keeps the regular and small icon boxes around the two outline sizes', () => {
  render(
    <>
      <EditorIcon as={Pencil} data-testid="edit" />
      <EditorIcon small as={Trash2} data-testid="remove" />
    </>,
  );
  for (const [name, size] of [
    ['edit', '24px'],
    ['remove', '20px'],
  ]) {
    const icon = screen.getByTestId(name);
    expect(icon).toHaveStyle({
      fontSize: size,
      padding: '2px',
      boxSizing: 'border-box',
    });
    expect(icon).toHaveAttribute('stroke', 'currentColor');
    expect(icon).toHaveAttribute('fill', 'none');
  }
});
