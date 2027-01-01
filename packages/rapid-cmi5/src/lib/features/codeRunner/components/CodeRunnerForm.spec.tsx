import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  ApiProviders,
  defaultCodeRunnerContent,
  FormCrudType,
  lightTheme,
  TextEditorContext,
} from '@rapid-cmi5/ui';
import { CodeRunnerContent } from '@rapid-cmi5/cmi5-build-common';
import { CodeRunnerForm } from './CodeRunnerForm';

const originalFetch = window.fetch;
afterEach(() => {
  window.fetch = originalFetch;
});

function openRunner(status: number, body: object, title = 'Count') {
  Object.assign(window, {
    fetch: async () => ({
      status,
      headers: { get: () => 'application/json' },
      json: async () => body,
    }),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const saved: CodeRunnerContent[] = [];
  render(
    <ThemeProvider theme={lightTheme}>
      <ApiProviders codeRunnerUrl="https://example.com">
        <QueryClientProvider client={client}>
          <TextEditorContext.Provider
            value={({ value, options }) => (
              <textarea aria-label={options?.ariaLabel} defaultValue={value} />
            )}
          >
            <CodeRunnerForm
              crudType={FormCrudType.edit}
              defaultFormData={{
                ...defaultCodeRunnerContent,
                title,
                programmingLanguage: 'python',
                languageVersion: '3.12',
              }}
              onSave={(_activity, data) => saved.push(data)}
            />
          </TextEditorContext.Provider>
        </QueryClientProvider>
      </ApiProviders>
    </ThemeProvider>,
  );
  return saved;
}

it('keeps the language error visible while settings are closed and accepts manual entries', async () => {
  const saved = openRunner(503, { message: 'Languages are unavailable.' });
  const settings = await screen.findByRole('button', {
    name: 'Code Runner settings',
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Languages are unavailable.',
  );
  expect(settings).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(settings);
  const version = screen.getByRole('textbox', { name: 'Version' });
  expect(version).toHaveValue('3.12');
  const slideKey = jest.fn();
  document.addEventListener('keydown', slideKey);
  fireEvent.keyDown(version, { key: 'a', ctrlKey: true });
  document.removeEventListener('keydown', slideKey);
  expect(slideKey).not.toHaveBeenCalled();
  expect(saved).toHaveLength(0);
  fireEvent.change(version, { target: { value: '3.11' } });
  fireEvent.click(settings);
  await waitFor(
    () =>
      expect(saved[saved.length - 1]).toMatchObject({
        languageVersion: '3.11',
        programmingLanguage: 'python',
      }),
    { timeout: 3000 },
  );
  expect(screen.getByRole('alert')).toBeVisible();
});

it('offers the versions of the new language and clears the previous choice', async () => {
  const saved = openRunner(200, { python: ['3.12'], ruby: ['3.3'] });
  fireEvent.click(
    await screen.findByRole('button', { name: 'Code Runner settings' }),
  );
  const language = await screen.findByRole('combobox', {
    name: 'Programming Language',
  });
  expect(screen.getByRole('combobox', { name: 'Version' })).toHaveTextContent(
    '3.12',
  );
  fireEvent.mouseDown(language);
  fireEvent.click(screen.getByRole('option', { name: 'ruby' }));
  expect(screen.getByText('Code Runner · ruby')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Version' }));
  expect(screen.queryByRole('option', { name: '3.12' })).toBeNull();
  expect(screen.getByRole('option', { name: '3.3' })).toBeVisible();
  await waitFor(
    () =>
      expect(saved[saved.length - 1]).toMatchObject({
        languageVersion: '',
        programmingLanguage: 'ruby',
      }),
    { timeout: 3000 },
  );
});

it('leaves the default title in the runner header until the author edits it', async () => {
  const saved = openRunner(200, {}, 'Code Runner');
  const title = await screen.findByRole('textbox', { name: 'Title' });
  expect(screen.getByText('Code Runner · python')).toBeVisible();
  expect(title).toHaveValue('');
  fireEvent.change(title, { target: { value: 'Find the total' } });
  await waitFor(() => expect(saved.at(-1)?.title).toBe('Find the total'), {
    timeout: 3000,
  });
});
