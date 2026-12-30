import { render, screen } from '@testing-library/react';
import { RotateCcw } from 'lucide-react';
import { dialogLayout } from '../styles/theme/workspace';
import { ButtonMainUi, ButtonMinorUi } from './buttons';

it('gives a main action the same side space with or without its icon', () => {
  render(
    <>
      <ButtonMainUi startIcon={<RotateCcw />}>Retry</ButtonMainUi>
      <ButtonMainUi>Submit</ButtonMainUi>
      <ButtonMainUi startIcon={null}>Continue</ButtonMainUi>
    </>,
  );
  for (const button of screen.getAllByRole('button')) {
    expect(getComputedStyle(button).paddingInline).toBe(
      `${dialogLayout.buttonInset}px`,
    );
  }
});

it('centres a lone icon in a square', () => {
  render(<ButtonMainUi aria-label="Confirm" />);
  const button = screen.getByRole('button');
  const style = getComputedStyle(button);
  expect(parseFloat(style.width)).toBeGreaterThan(0);
  expect(style.width).toBe(style.height);
  const icon = button.querySelector('.MuiButton-startIcon');
  if (!icon) throw new Error('Missing icon.');
  expect(getComputedStyle(icon).margin).toBe('0px');
});

it('keeps a minor action icon away from the edge', () => {
  render(<ButtonMinorUi startIcon={<RotateCcw />}>Retry</ButtonMinorUi>);
  const button = screen.getByRole('button');
  const icon = button.querySelector('.MuiButton-startIcon');
  if (!icon) throw new Error('Missing icon.');
  const inset =
    parseFloat(getComputedStyle(button).paddingInline) +
    parseFloat(getComputedStyle(icon).marginInlineStart);
  expect(inset).toBe(dialogLayout.buttonInset);
});

it('uses the same side space for minor actions with icons, labels and tooltips', () => {
  render(
    <>
      <ButtonMinorUi startIcon={<RotateCcw />}>Retry</ButtonMinorUi>
      <ButtonMinorUi>Cancel</ButtonMinorUi>
      <ButtonMinorUi tooltip="Retry now" startIcon={<RotateCcw />}>
        Retry
      </ButtonMinorUi>
    </>,
  );
  for (const button of screen.getAllByRole('button')) {
    expect(getComputedStyle(button).paddingInline).toBe(
      `${dialogLayout.buttonInset}px`,
    );
  }
});
