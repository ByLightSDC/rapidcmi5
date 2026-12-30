import '@testing-library/jest-dom';
import { ProductThemeProvider } from '../styles/theme/ProductThemeProvider';
import { productTokens } from '../styles/theme/tokens';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { SearchPopover } from './SearchPopover';

function Courses() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [course, setCourse] = useState('Maps');
  return (
    <>
      <button onClick={(event) => setAnchor(event.currentTarget)}>
        {course}
      </button>
      <SearchPopover
        label="Search courses"
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        groups={[
          {
            label: 'Courses',
            items: ['Maps', 'Weather', 'Tides'].map((label) => ({
              id: label,
              label,
              disabledReason: label === 'Weather' ? 'Unavailable' : undefined,
              onSelect: () => setCourse(label),
            })),
          },
        ]}
      />
    </>
  );
}

test('arrow keys keep focus in the field and skip unavailable courses', async () => {
  const user = userEvent.setup();
  render(<Courses />);
  await user.click(screen.getByRole('button'));
  const input = screen.getByRole('combobox', { name: 'Search courses' });
  expect(input).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute(
    'aria-activedescendant',
    screen.getByRole('option', { name: 'Tides' }).id,
  );
  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Tides' })).toHaveFocus(),
  );
});

test('an empty search clears on Escape before closing and returning focus', async () => {
  const user = userEvent.setup();
  render(<Courses />);
  const trigger = screen.getByRole('button');
  await user.click(trigger);
  await user.keyboard('zzz{Enter}');
  expect(screen.getByText('No results')).toBeVisible();
  await user.keyboard('{Escape}');
  expect(screen.getAllByRole('option')).toHaveLength(3);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
});

test('composition does not select a result and a click selects the filtered item', async () => {
  const user = userEvent.setup();
  render(<Courses />);
  await user.click(screen.getByRole('button'));
  const input = screen.getByRole('combobox');
  await user.type(input, 'TID');
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await user.click(screen.getByRole('option', { name: 'Tides' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Tides' })).toHaveFocus(),
  );
});

test('the popover takes its panel color from the surrounding theme outside the app root', async () => {
  const user = userEvent.setup();
  render(
    <ProductThemeProvider preference="dark">
      <Courses />
    </ProductThemeProvider>,
  );
  await user.click(screen.getByRole('button'));
  const surface = screen.getByRole('presentation');
  expect(getComputedStyle(surface).getPropertyValue('--rc-panel')).toBe(
    productTokens.surface.dark.panel,
  );
});

function InsertMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [result, setResult] = useState('');
  return (
    <>
      <button onClick={(event) => setAnchor(event.currentTarget)}>
        Insert
      </button>
      <SearchPopover
        label="Search blocks"
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        onDismiss={() => {
          setAnchor(null);
          setResult('Returned to slide');
        }}
        groups={(query) => [
          {
            items:
              query === 'tip'
                ? [
                    {
                      id: 'tip',
                      label: 'Tip',
                      onSelect: () => setResult('Tip added'),
                    },
                  ]
                : [{ id: 'callouts', label: 'Callouts', search: 'tip' }],
          },
        ]}
      />
      <output>{result}</output>
    </>
  );
}

test.each(['Escape', 'backdrop'])(
  'Insert can take back focus on one %s even during a search',
  async (how) => {
    const user = userEvent.setup();
    render(<InsertMenu />);
    const trigger = screen.getByRole('button');
    await user.click(trigger);
    await user.keyboard('call');
    if (how === 'Escape') await user.keyboard('{Escape}');
    else {
      const backdrop = document.querySelector('.MuiBackdrop-root');
      if (!backdrop) throw new Error('The popover has no backdrop.');
      await user.click(backdrop);
    }
    await waitFor(() =>
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Returned to slide');
    expect(trigger).not.toHaveFocus();
  },
);

test('choosing a category searches again and leaves the next result ready for Enter', async () => {
  const user = userEvent.setup();
  render(<InsertMenu />);
  await user.click(screen.getByRole('button'));
  await user.click(screen.getByRole('option', { name: 'Callouts' }));
  expect(screen.getByRole('combobox')).toHaveValue('tip');
  expect(screen.getByRole('combobox')).toHaveFocus();
  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('Tip added'),
  );
});
