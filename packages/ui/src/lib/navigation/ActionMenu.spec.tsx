import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ActionMenu } from './ActionMenu';

function Example() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [result, setResult] = useState('No action');
  return (
    <>
      <button onClick={(event) => setAnchor(event.currentTarget)}>
        Options
      </button>
      <ActionMenu
        label="Slide options"
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        groups={[
          {
            label: 'Edit',
            items: [
              {
                id: 'rename',
                label: 'Rename',
                detail: 'The file name stays the same',
                shortcut: 'F2',
                onSelect: () => setResult('Renamed'),
              },
              {
                id: 'move',
                label: 'Move up',
                disabledReason: 'Already first',
                onSelect: () => setResult('Moved'),
              },
            ],
          },
          {
            items: [
              {
                id: 'delete',
                label: 'Delete',
                danger: true,
                onSelect: () => setResult('Deleted'),
              },
            ],
          },
        ]}
      />
      <output>{result}</output>
    </>
  );
}

test('arrow navigation skips unavailable actions and returns focus after selection', async () => {
  const user = userEvent.setup();
  render(<Example />);
  const trigger = screen.getByRole('button', { name: 'Options' });
  await user.click(trigger);
  expect(screen.getByRole('menu', { name: 'Slide options' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
  expect(screen.getByText('F2')).toBeVisible();
  expect(
    screen.getByRole('menuitem', { name: 'Rename' }),
  ).toHaveAccessibleDescription('The file name stays the same');
  expect(
    screen.getByRole('menuitem', { name: 'Move up' }),
  ).toHaveAccessibleDescription('Already first');
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.getByRole('status')).toHaveTextContent('Deleted');
});

test('escape dismisses the menu without selecting an action', async () => {
  const user = userEvent.setup();
  render(<Example />);
  const trigger = screen.getByRole('button', { name: 'Options' });
  await user.click(trigger);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.getByRole('status')).toHaveTextContent('No action');
});
