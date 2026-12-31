import { render, screen } from '@testing-library/react';
import ScenarioMock from './ScenarioMock';

it('uses a lab name placeholder in Preview', () => {
  render(<ScenarioMock />);
  expect(screen.getByRole('heading', { name: 'Lab name' })).toBeTruthy();
});
