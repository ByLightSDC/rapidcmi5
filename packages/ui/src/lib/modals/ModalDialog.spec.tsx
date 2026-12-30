import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ModalDialog } from './ModalDialog';

function Question() {
  const [result, setResult] = useState('');
  return result ? (
    <output>{result}</output>
  ) : (
    <ModalDialog
      title="New project"
      dialogProps={{ open: true }}
      buttons={['Cancel', 'Create project']}
      onDismiss={() => setResult('Closed without creating')}
      handleAction={(index) => setResult(index === 0 ? 'Canceled' : 'Created')}
    />
  );
}

test.each([
  ['Close', 'Closed without creating'],
  ['Cancel', 'Canceled'],
  ['Create project', 'Created'],
])('the %s action routes to its own handler', async (name, result) => {
  const user = userEvent.setup();
  render(<Question />);
  expect(screen.getByRole('dialog', { name: 'New project' })).toBeVisible();
  await user.click(screen.getByRole('button', { name }));
  expect(screen.getByRole('status')).toHaveTextContent(result);
});
