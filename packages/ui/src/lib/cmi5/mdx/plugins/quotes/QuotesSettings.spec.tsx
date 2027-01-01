import { ThemeProvider } from '@mui/material';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { lightTheme } from '../../../../styles/muiTheme';
import { QuotesSettings } from './QuotesSettings';
import { QUOTE_PRESETS } from './constants';

const mockUpload = jest.fn();
const mockToast = jest.fn();

jest.mock('@mdxeditor/editor', () => ({
  Cell: jest.fn(),
  useCellValue: () => mockUpload,
}));

jest.mock('../../../../utility/useToaster', () => ({
  useToaster: () => mockToast,
}));

it('keeps the current avatar on upload failure and lets the author retry', async () => {
  const handleSubmit = jest.fn();
  const handleCancel = jest.fn();
  const file = new File(['image'], 'avatar.png', { type: 'image/png' });
  const savedPath = './Assets/Images/avatar-1.png';
  mockUpload.mockResolvedValueOnce('').mockResolvedValueOnce(savedPath);

  render(
    <ThemeProvider theme={lightTheme}>
      <QuotesSettings
        currentPreset={QUOTE_PRESETS[0]}
        currentAvatar="./Assets/Images/avatar.png"
        handleSubmit={handleSubmit}
        handleCancel={handleCancel}
      />
    </ThemeProvider>,
  );
  fireEvent.change(screen.getByLabelText('Choose author photo'), {
    target: { files: [file] },
  });
  const apply = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  };

  await act(async () => apply());
  expect(mockUpload).toHaveBeenCalledWith(file);
  expect(handleSubmit).not.toHaveBeenCalled();
  expect(handleCancel).not.toHaveBeenCalled();

  await act(async () => apply());
  expect(handleSubmit).toHaveBeenCalledTimes(1);
  expect(handleSubmit).toHaveBeenCalledWith(QUOTE_PRESETS[0], savedPath);
});

function openQuotes(handleSubmit = jest.fn()) {
  const view = render(
    <ThemeProvider theme={lightTheme}>
      <QuotesSettings
        currentAvatar="old.png"
        handleCancel={jest.fn()}
        handleSubmit={handleSubmit}
      />
    </ThemeProvider>,
  );
  fireEvent.change(screen.getByLabelText('Choose author photo'), {
    target: { files: [new File(['image'], 'new.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  return view;
}

it('reports a rejected avatar and keeps the dialog open', async () => {
  mockUpload.mockRejectedValueOnce(new Error('Failed'));
  const submit = jest.fn();
  openQuotes(submit);
  expect(await screen.findByRole('button', { name: 'Apply' })).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  expect(mockToast.mock.calls).toEqual([
    [
      expect.objectContaining({
        severity: 'error',
        message: expect.stringContaining('new.png'),
      }),
    ],
  ]);
});

it.each(['cancel', 'unmount'])('ignores an avatar after %s', async (action) => {
  let finish: (path: string) => void;
  mockUpload.mockReturnValueOnce(
    new Promise<string>((resolve) => {
      finish = resolve;
    }),
  );
  const submit = jest.fn();
  const view = openQuotes(submit);
  if (action === 'cancel')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  else view.unmount();
  await act(async () => finish('saved.png'));
  expect(submit).not.toHaveBeenCalled();
});

it('keeps Apply disabled until the parent finishes saving', async () => {
  let finish: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  mockUpload.mockResolvedValueOnce('saved.png');
  const submit = jest.fn(() => pending);
  openQuotes(submit);
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled'),
  ).toBe(true);
  await act(async () => finish());
  expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
});

it('reports a rejected submit and restores Apply', async () => {
  mockToast.mockClear();
  mockUpload.mockResolvedValueOnce('saved.png');
  openQuotes(jest.fn().mockRejectedValue(new Error('Failed')));
  expect(await screen.findByRole('button', { name: 'Apply' })).toBeTruthy();
  expect(mockToast.mock.calls).toEqual([
    [
      expect.objectContaining({
        severity: 'error',
        message: expect.stringContaining('quotes'),
      }),
    ],
  ]);
});

it('starts a new quote in the compact horizontal layout', async () => {
  const handleSubmit = jest.fn();
  render(
    <ThemeProvider theme={lightTheme}>
      <QuotesSettings handleCancel={jest.fn()} handleSubmit={handleSubmit} />
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() =>
    expect(handleSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ id: '4' }),
      expect.any(String),
    ),
  );
});

it('removes an author photo only on Apply', async () => {
  const submit = jest.fn();
  render(
    <ThemeProvider theme={lightTheme}>
      <QuotesSettings
        currentAvatar="old.png"
        handleCancel={jest.fn()}
        handleSubmit={submit}
      />
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove author photo' }));
  expect(screen.getByText('No photo chosen')).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Apply' })),
  );
  expect(submit).toHaveBeenCalledWith(expect.anything(), '');
});
