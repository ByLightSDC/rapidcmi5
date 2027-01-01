import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  ContentWidthEnum,
  Rc5Theme,
  UnreadSlideError,
} from '@rapid-cmi5/cmi5-build-common';
import { lightTheme } from '@rapid-cmi5/ui';
import {
  ConfirmLabLinks,
  DownloadCmi5Outcome,
  DownloadCmi5Type,
} from '../../../../state/dialogs/CourseBuilderApiTypes';
import type { CourseProblem } from '../../../../features/courseProblems/courseProblems';
import { downloadCmi5ZipModalId } from '../../../../state/dialogs/constants';
import { DownloadCmi5ZipForm } from './DownloadCmi5ZipForm';

type ReportMissingSlide = (message: string) => void;
const mockExport = jest.fn<
  Promise<DownloadCmi5Outcome>,
  [DownloadCmi5Type, ReportMissingSlide, ConfirmLabLinks]
>();

let mockLabAddress = 'https://labs.example.com/api';
jest.mock('../../../../state/session/RapidCmi5OptsContext', () => ({
  useRapidCmi5Opts: () => ({
    apiUrls: { rangeUrl: mockLabAddress },
  }),
}));

const mockClearExport = jest.fn();
const mockMeasure = jest.fn<Promise<number | undefined>, []>();
const mockReadCourse = jest.fn<Promise<object | undefined>, []>();
const mockFindProblems = jest.fn<
  Promise<CourseProblem[]>,
  [object, AbortSignal]
>();
const mockPictures = jest.fn<CourseProblem[], []>();

// The real context module loads the whole editor, and the form only needs the export action.
jest.mock('../../../../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({
    handleDownloadCmi5Zip: (
      req: DownloadCmi5Type,
      reportMissingSlide: ReportMissingSlide,
      confirm: ConfirmLabLinks,
    ) => mockExport(req, reportMissingSlide, confirm),
    clearExport: () => mockClearExport(),
    readSavedCourse: async () => {
      const courseData = await mockReadCourse();
      return courseData && { courseData, includeEditor: false };
    },
    measurePackage: () => mockMeasure(),
  }),
}));

// The checks have a spec of their own, and need the real Markdown parser.
jest.mock('../../../../features/courseProblems/courseProblems', () => ({
  inspectCourse: async (course: object, signal: AbortSignal) => ({
    problems: await mockFindProblems(course, signal),
    pictures: mockPictures(),
    questions: 5,
    labLessons: 1,
  }),
}));

const mockSettings = jest.fn();
jest.mock('../../../../app/HostOptionsContext', () => ({
  useHostOptions: () => ({ settings: { open: mockSettings } }),
}));

const onAnswer = jest.fn();
const onClose = jest.fn();
const onOpenSlide = jest.fn();
const answer = [downloadCmi5ZipModalId, 1, { zipName: 'course.zip' }];

const form = (courseTheme?: Rc5Theme, courseDirty = false) => (
  <ThemeProvider theme={lightTheme}>
    <NotificationsProvider>
      <DownloadCmi5ZipForm
        courseTheme={courseTheme}
        courseDirty={courseDirty}
        saveCourseFile={async () => []}
        defaultData={{ zipName: 'course.zip' }}
        modalObj={{ type: downloadCmi5ZipModalId, id: null, name: null }}
        slideStep={(filepath) =>
          filepath === 'course/one.md' ? onOpenSlide : undefined
        }
        handleCloseModal={onClose}
        handleModalAction={onAnswer}
      />
    </NotificationsProvider>
  </ThemeProvider>
);

const renderForm = () => render(form());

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
    mockPictures.mockReturnValue([]);
    mockMeasure.mockResolvedValue(13_740_000);
  });

  it('offers to save only until the new appearance is written, even if the download is canceled', async () => {
    mockExport.mockResolvedValue('canceled');
    const original = { contentWidth: ContentWidthEnum.Small };
    const changed = { contentWidth: ContentWidthEnum.Large };
    const { rerender } = render(form(original));
    await waitFor(() => expect(submitButton()).toBeEnabled());
    rerender(form(changed, true));
    expect(submitButton()).toHaveTextContent('Save and export');
    rerender(form({ ...original }, true));
    expect(submitButton()).toHaveTextContent('Export');
    rerender(form(changed, true));
    await submit();
    await waitFor(() => expect(submitButton()).toHaveTextContent('Export'));
    rerender(form(original, true));
    expect(submitButton()).toHaveTextContent('Save and export');
  });

  it('opens the full list of problems and still exports', async () => {
    mockFindProblems.mockResolvedValue(
      [1, 2, 3, 4, 5, 6, 7, 8].map((slide) => ({
        message: `Problem ${slide}`,
      })),
    );
    mockExport.mockResolvedValue('started');
    renderForm();

    fireEvent.click(
      await screen.findByRole('button', { name: /8 course problems/ }),
    );
    const title = await screen.findByText('Check these before you export');
    expect(title.closest('[role=alert]')?.textContent).toBe(
      'Check these before you exportProblem 1Problem 2Problem 3Problem 4Problem 5Problem 6Problem 7Problem 8You can still download the package.',
    );
    await submit();
    expect(await screen.findAllByText('Download started')).toHaveLength(1);
  });

  it('closes for the slide of a hint, and links no slide that is gone', async () => {
    const hint = (title: string, filepath: string) => ({
      lesson: 'Basics',
      slide: { title, filepath },
      message: '1 picture.',
    });
    mockPictures.mockReturnValue([
      hint('One', 'course/one.md'),
      hint('Two', 'course/two.md'),
    ]);
    renderForm();

    fireEvent.click(
      await screen.findByRole('button', {
        name: /^All course checks passed · 2 hints/,
      }),
    );
    expect(screen.getByText(/slide "Two": 1 picture/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /"Two"/ })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Lesson "Basics", slide "One":' }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(onOpenSlide).toHaveBeenCalled();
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

  it('names the unreadable slide when reading the course stops there', async () => {
    mockReadCourse.mockRejectedValue(new UnreadSlideError('unit/intro.md'));
    renderForm();
    fireEvent.click(
      await screen.findByRole('button', { name: /1 course problem/ }),
    );
    expect(screen.getByText(/intro.md.*could not be read/)).toBeVisible();
    expect(screen.queryByText(/You can still download/)).toBeNull();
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

  it('skips a retry without announcing another download', async () => {
    mockExport.mockImplementation(async (_req, _report, confirm) => {
      await confirm(['Tides'], 'previous');
      return 'skipped';
    });
    renderForm();
    await submit();
    const skip = await screen.findByRole('button', { name: 'Skip links' });
    expect(screen.queryByText(/Download started/)).toBeNull();
    fireEvent.click(skip);
    expect(
      await screen.findByText('Remaining lab links skipped'),
    ).toBeVisible();
    expect(screen.queryByText(/Download started/)).toBeNull();
  });

  it('explains why a configured lab address cannot be used without displaying it', async () => {
    mockLabAddress = 'file:///invalid';
    try {
      mockExport.mockImplementation(async (_req, _report, confirm) => {
        await confirm(['Tides'], 'started');
        return 'started';
      });
      renderForm();
      await submit();
      expect(
        await screen.findByText(/lab address.*HTTP or HTTPS/i),
      ).toBeVisible();
      expect(screen.queryByText(/invalid/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Link labs' })).toBeNull();
    } finally {
      mockLabAddress = 'https://labs.example.com/api';
    }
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
    expect(screen.getByDisplayValue('course')).toBeInTheDocument();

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

it('lists the course and lessons with a single fixed zip suffix', async () => {
  jest.clearAllMocks();
  mockReadCourse.mockResolvedValue({
    courseTitle: 'Waves',
    blocks: [
      {
        aus: [
          { auName: 'Tides', slides: [{}, {}] },
          { auName: 'Swell', slides: [{}] },
        ],
      },
    ],
  });
  mockFindProblems.mockResolvedValue([]);
  mockExport.mockResolvedValue('started');
  renderForm();
  expect(await screen.findByText('Export course')).toBeVisible();
  expect(await screen.findByText('Waves', { selector: 'span' })).toBeVisible();
  expect(screen.getByText('Tides')).toBeVisible();
  expect(screen.getByText('Swell')).toBeVisible();
  expect(
    await screen.findByText(
      '2 lessons · 3 slides · 5 questions · about 13.7 MB',
    ),
  ).toBeVisible();
  expect(screen.getByText('2 slides')).toBeVisible();
  expect(screen.getByText('1 slide')).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: /All course checks passed/ }),
  );
  expect(screen.getByText(/No problems found/)).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: /Lab connections.*1 lesson/ }),
  );
  expect(mockSettings).toHaveBeenCalledWith('lab-connections', {
    changed: false,
    close: onClose,
  });
  fireEvent.click(screen.getByRole('button', { name: /Player appearance/ }));
  expect(mockSettings).toHaveBeenCalledWith('player-appearance', {
    changed: false,
    close: onClose,
  });
  const field = screen.getByRole('textbox', { name: /File name/ });
  expect(field).toHaveValue('course');
  expect(screen.getByText('.zip')).toBeVisible();
  fireEvent.change(field, { target: { value: 'Tides.zip' } });
  await submit();
  await waitFor(() =>
    expect(onAnswer).toHaveBeenCalledWith(downloadCmi5ZipModalId, 1, {
      zipName: 'Tides.zip',
    }),
  );
  expect(mockReadCourse).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  'waits for a separate lab decision after the save and passes back %s',
  async (agree) => {
    jest.clearAllMocks();
    mockReadCourse.mockResolvedValue({
      courseTitle: 'Sailing',
      blocks: [
        {
          aus: [
            { auName: 'Tides', rangeosScenarioName: 'Lab A' },
            { auName: 'Swell' },
          ],
        },
      ],
    });
    mockFindProblems.mockResolvedValue([]);
    const decided = jest.fn();
    mockExport.mockImplementation(async (_req, _report, confirm) => {
      const saved = { filePath: '/downloads/course.zip' };
      decided(await confirm(['Tides'], saved));
      return saved;
    });
    renderForm();
    expect(
      await screen.findByText('Sailing', { selector: 'span' }),
    ).toBeVisible();
    expect(
      screen.getByText('labs.example.com', { exact: false }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Link labs' })).toBeNull();
    await submit();
    expect(
      await screen.findByText(/saved to .downloads.course.zip/),
    ).toBeVisible();
    expect(screen.getByText('Tides')).toBeVisible();
    expect(screen.queryByText('Swell')).toBeNull();
    expect(decided).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: agree ? 'Link labs' : 'Skip links' }),
    );
    await waitFor(() => expect(decided).toHaveBeenCalledWith(agree));
    expect(onAnswer).toHaveBeenCalledTimes(1);
  },
);
