import '@testing-library/jest-dom';
import { createRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SearchBar } from './SearchBar';

function Search(props: Partial<Parameters<typeof SearchBar>[0]>) {
  const [query, setQuery] = useState('');
  return (
    <SearchBar
      searchQuery={query}
      isDisabled={false}
      handleSearchChange={(event) => setQuery(event.target.value)}
      handleClearSearch={() => setQuery('')}
      {...props}
    />
  );
}

it('names the field after its placeholder and the clear button', async () => {
  const user = userEvent.setup();
  render(<Search placeholder="Search images" />);
  const field = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Search images',
  });
  expect(screen.queryByRole('button')).toBeNull();

  await user.type(field, 'router');
  await user.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(field.value).toBe('');
});

it('takes its own names and gives the field to its owner', async () => {
  const user = userEvent.setup();
  const field = createRef<HTMLInputElement>();
  render(
    <Search
      inputLabel="Search projects"
      clearLabel="Show all projects"
      inputRef={field}
    />,
  );
  expect(field.current).toBe(
    screen.getByRole('textbox', { name: 'Search projects' }),
  );
  await user.type(screen.getByRole('textbox'), 'a');
  expect(
    screen.getByRole('button', { name: 'Show all projects' }),
  ).toBeTruthy();
});

it('offers a shortcut for an empty search and a clear action after typing', async () => {
  const user = userEvent.setup();
  render(<Search inputLabel="Search projects" shortcut="/" />);
  const input = screen.getByRole('textbox', { name: 'Search projects' });
  expect(input).toHaveAttribute('aria-keyshortcuts', '/');
  expect(screen.getByText('/')).toBeVisible();
  await user.type(input, 'Networks');
  expect(screen.queryByText('/')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(input).toHaveValue('');
  expect(screen.getByText('/')).toBeVisible();
});
