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

const mockClearExport = jest.fn();
const mockReadCourse = jest.fn<Promise<object | undefined>, []>();
const mockFindProblems = jest.fn<Promise<string[]>, [object, AbortSignal]>();

// The real context module loads the whole editor, and the form only needs the export action.
jest.mock('../../../../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({
    handleDownloadCmi5Zip: (
      req: DownloadCmi5Type,
      reportMissingSlide: ReportMissingSlide,
    ) => mockExport(req, reportMissingSlide),
    clearExport: () => mockClearExport(),
    readSavedCourse: () => mockReadCourse(),
  }),
}));

// The checks have a spec of their own, and need the real Markdown parser.
jest.mock('../../../../features/courseProblems/courseProblems', () => ({
  findCourseProblems: (course: object, signal: AbortSignal) =>
    mockFindProblems(course, signal),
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
  beforeEach(() => {
    jest.resetAllMocks();
    mockReadCourse.mockResolvedValue({ courseTitle: 'Course' });
    mockFindProblems.mockResolvedValue([]);
  });

  it('lists at most five problems and still exports', async () => {
    mockFindProblems.mockResolvedValue(
      [1, 2, 3, 4, 5, 6, 7, 8].map((slide) => `Problem ${slide}`),
    );
    mockExport.mockResolvedValue('started');
    renderForm();

    const title = await screen.findByText('Check these before you export');
    expect(title.closest('[role=alert]')?.textContent).toBe(
      'Check these before you exportProblem 1Problem 2Problem 3Problem 4Problem 5and 3 moreYou can still download the package.',
    );
    await submit();
    expect(await screen.findAllByText('Download started')).toHaveLength(1);
  });

  it.each([
    ['is still being read', () => new Promise<undefined>(() => undefined)],
    ['cannot be read', () => Promise.reject(new Error('unreadable'))],
  ])('exports as before while the course %s', async (_state, read) => {
    mockReadCourse.mockImplementation(read);
    mockExport.mockResolvedValue('started');
    renderForm();

    await submit();
    expect(await screen.findAllByText('Download started')).toHaveLength(1);
    expect(screen.queryByText('Check these before you export')).toBeNull();
  });

  it('stops checking the course when it closes', async () => {
    mockFindProblems.mockReturnValue(new Promise(() => undefined));
    const { unmount } = renderForm();
    await waitFor(() => expect(mockFindProblems).toHaveBeenCalled());

    const [[course, signal]] = mockFindProblems.mock.calls;
    expect(course).toEqual({ courseTitle: 'Course' });
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
    expect(mockClearExport).toHaveBeenCalledTimes(1);
  });

  it('announces a successful retry without promising another package', async () => {
    mockExport.mockResolvedValue('linked');
    renderForm();
    await submit();
    expect(await screen.findByText('Lab links finished')).toBeVisible();
    expect(onAnswer.mock.calls).toEqual([answer]);
  });

  it('announces the start of a download once and answers with the form data', async () => {
    mockExport.mockResolvedValue('started');
    renderForm();

    await submit();

    expect(await screen.findAllByText('Download started')).toHaveLength(1);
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
      return 'started';
    });
    renderForm();

    await submit();

    const warning = await screen.findByText(/^Download started\./);
    expect(warning.textContent).toBe(
      ['Download started. Some slides are missing.', ...lines].join('\n'),
    );
    expect(screen.queryByText('Download started')).not.toBeInTheDocument();
    expect(onAnswer.mock.calls).toEqual([answer]);
  });

  it('names the saved course on the desktop', async () => {
    mockExport.mockResolvedValue({ filePath: '/downloads/course.zip' });
    renderForm();
    await submit();
    expect(
      await screen.findByText('Course saved to /downloads/course.zip'),
    ).toBeInTheDocument();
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

    mockExport.mockResolvedValueOnce('started');
    await submit();

    expect(await screen.findByText('Download started')).toBeInTheDocument();
    expect(onAnswer.mock.calls).toEqual([answer]);
  });

  it('shows the error of a failed export and does not announce success', async () => {
    mockExport.mockRejectedValue(new Error('The disk is full'));
    renderForm();

    await submit();

    expect(await screen.findByText('The disk is full')).toBeInTheDocument();
    expect(screen.queryByText('Download started')).not.toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    await waitFor(() => expect(submitButton()).toBeEnabled());
  });
});
