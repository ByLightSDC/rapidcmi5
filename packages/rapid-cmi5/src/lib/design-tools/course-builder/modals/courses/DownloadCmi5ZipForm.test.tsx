import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { lightTheme } from '@rapid-cmi5/ui';
import {
  DownloadCmi5Outcome,
  DownloadCmi5Type,
} from '../../../../state/dialogs/CourseBuilderApiTypes';
import { downloadCmi5ZipModalId } from '../../../../state/dialogs/constants';
import { DownloadCmi5ZipForm } from './DownloadCmi5ZipForm';

type ReportMissingSlide = (message: string) => void;
const mockExport = jest.fn<
  Promise<DownloadCmi5Outcome>,
  [DownloadCmi5Type, ReportMissingSlide]
>();

// The real context module loads the whole editor, and the form only needs the export action.
jest.mock('../../../../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({
    handleDownloadCmi5Zip: (
      req: DownloadCmi5Type,
      reportMissingSlide: ReportMissingSlide,
    ) => mockExport(req, reportMissingSlide),
  }),
}));

const onAnswer = jest.fn();
const onClose = jest.fn();
const answer = [downloadCmi5ZipModalId, 1, { zipName: 'course.zip' }];

const renderForm = () =>
  render(
    <ThemeProvider theme={lightTheme}>
      <NotificationsProvider>
        <DownloadCmi5ZipForm
          defaultData={{ zipName: 'course.zip' }}
          modalObj={{ type: downloadCmi5ZipModalId, id: null, name: null }}
          handleCloseModal={onClose}
          handleModalAction={onAnswer}
        />
      </NotificationsProvider>
    </ThemeProvider>,
  );

const submitButton = () => screen.getByTestId('submit-button');

const submit = async () => {
  await waitFor(() => expect(submitButton()).toBeEnabled());
  fireEvent.click(submitButton());
};

describe('the export form', () => {
  beforeEach(() => jest.resetAllMocks());

  it('announces a completed export once and answers with the form data', async () => {
    mockExport.mockResolvedValue('completed');
    renderForm();

    await submit();

    expect(await screen.findAllByText('Download Succeeded')).toHaveLength(1);
    expect(onAnswer.mock.calls).toEqual([answer]);
  });

  it.each([
    [2, ['Slide 1 is empty.', 'Slide 2 is empty.']],
    [
      7,
      [
        'Slide 1 is empty.',
        'Slide 2 is empty.',
        'Slide 3 is empty.',
        'Slide 4 is empty.',
        'Slide 5 is empty.',
        'Slides with the same problem: 2 more.',
      ],
    ],
  ])('warns about %i missing slides in the package', async (count, lines) => {
    mockExport.mockImplementation(async (_req, reportMissingSlide) => {
      for (let slide = 1; slide <= count; slide++)
        reportMissingSlide(`Slide ${slide} is empty.`);
      return 'completed';
    });
    renderForm();

    await submit();

    const warning = await screen.findByText(/^The package was downloaded/);
    expect(warning.textContent).toBe(
      ['The package was downloaded, but slides are missing.', ...lines].join(
        '\n',
      ),
    );
    expect(screen.queryByText('Download Succeeded')).not.toBeInTheDocument();
    expect(onAnswer.mock.calls).toEqual([answer]);
  });

  it('stays open and usable without a message when the export is cancelled', async () => {
    mockExport.mockResolvedValueOnce('canceled');
    renderForm();

    await submit();
    await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(submitButton()).toBeEnabled());

    // Notifications sit behind the open dialog, so they are hidden from the role query by default.
    expect(
      screen.queryByRole('alert', { hidden: true }),
    ).not.toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('course.zip')).toBeInTheDocument();

    mockExport.mockResolvedValueOnce('completed');
    await submit();

    expect(await screen.findByText('Download Succeeded')).toBeInTheDocument();
    expect(onAnswer.mock.calls).toEqual([answer]);
  });

  it('shows the error of a failed export and does not announce success', async () => {
    mockExport.mockRejectedValue(new Error('The disk is full'));
    renderForm();

    await submit();

    expect(await screen.findByText('The disk is full')).toBeInTheDocument();
    expect(screen.queryByText('Download Succeeded')).not.toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    await waitFor(() => expect(submitButton()).toBeEnabled());
  });
});
