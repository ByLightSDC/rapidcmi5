import '@testing-library/jest-dom';
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PanelTitle } from './PanelTitle';

test('the panel can focus its label before the actions and hide button', async () => {
  const user = userEvent.setup();
  const ref = createRef<HTMLHeadingElement>();
  render(
    <section aria-labelledby="outline">
      <PanelTitle
        ref={ref}
        id="outline"
        title="Course outline"
        actions={<button>New</button>}
        hideButton={<button>Hide side panel</button>}
      />
    </section>,
  );
  expect(screen.getByRole('region', { name: 'Course outline' })).toBeVisible();
  ref.current?.focus();
  expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'New' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Hide side panel' })).toHaveFocus();
});
