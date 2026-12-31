import { render, screen } from '@testing-library/react';
import { SlideActivityType } from '@rapid-cmi5/cmi5-build-common';
import { previewLab } from './previewLab';

const { SCENARIO, CONSOLES } = SlideActivityType;

it.each([
  [SCENARIO, false, 'Lab · One person'],
  [SCENARIO, true, 'Lab · Class'],
  [CONSOLES, false, 'Lab · Team'],
] as const)(
  'names who a %s lab is for when the class prompt is %s',
  (kind, promptClass, audience) => {
    const content = { uuid: 'lab', name: 'Router setup', promptClass };
    render(previewLab({ kind, auProps: {}, content }));
    expect(screen.getByText(audience)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Router setup' })).toBeTruthy();
    expect(screen.getByText('Labs start in the LMS.')).toBeTruthy();
  },
);

it('uses a placeholder for a lab without a name', () => {
  const content = { uuid: 'lab', name: '' };
  render(previewLab({ kind: SCENARIO, auProps: {}, content }));
  expect(screen.getByRole('heading', { name: 'Lab name' })).toBeTruthy();
});
