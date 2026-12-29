import { getContrastRatio, Theme, ThemeProvider } from '@mui/material/styles';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { defaultCourseAuData } from '../session/constants';
import auReducer, { initialState } from '../redux/auReducer';
import navigationReducer from '../redux/navigationReducer';
import { initializeCourseAUProgress } from '../utils/CourseAUProgressHelpers';
import TabPanel from './TabPanel';

// The package entry loads every editor plugin, which Jest cannot parse. The theme
// files behind it are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const styles = '../../../../../packages/ui/src/lib/styles';
  return {
    ...jest.requireActual(`${styles}/theme`),
    config: {},
    useCoursePresentation: () => ({ logoPath: undefined }),
  };
});

// The course themes are not part of the public entry, so they come from their file.
const { courseDarkTheme, courseLightTheme } = jest.requireActual<
  Record<'courseDarkTheme' | 'courseLightTheme', Theme>
>('../../../../../packages/ui/src/lib/styles/theme/courseThemes');

const slides = Array.from({ length: 18 }, (_, index) => ({
  ...defaultCourseAuData.slides[0],
  slideTitle: `Page ${index + 1}`,
}));
const auJson = { ...defaultCourseAuData, slides };

/** Reports the Exit tab at the end of the list as in or out of view. */
let reportExitTab: (isIntersecting: boolean) => void;

function renderPanel(theme: Theme, activeTab: number) {
  const courseAUProgress = initializeCourseAUProgress({ auJson });
  const store = configureStore({
    reducer: { au: auReducer, navigation: navigationReducer },
    preloadedState: {
      au: { ...initialState, auJson, courseAUProgress },
      navigation: { activeTab },
    },
  });

  return render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <TabPanel />
      </ThemeProvider>
    </Provider>,
  );
}

/** The colour behind an element: its own fill, or the nearest one around it. */
function fillBehind(element: Element | null): string {
  if (!element) throw new Error('Nothing behind the element has a fill.');
  const { backgroundColor } = getComputedStyle(element);
  return backgroundColor &&
    !['transparent', 'rgba(0, 0, 0, 0)'].includes(backgroundColor)
    ? backgroundColor
    : fillBehind(element.parentElement);
}

describe.each([
  ['light', courseLightTheme],
  ['dark', courseDarkTheme],
])('the slide list in %s mode', (_, theme) => {
  const RealObserver = window.IntersectionObserver;

  beforeEach(() => {
    window.IntersectionObserver = class extends RealObserver {
      constructor(callback: IntersectionObserverCallback) {
        super(callback);
        reportExitTab = (isIntersecting) => {
          const [entry] = [{ isIntersecting }] as IntersectionObserverEntry[];
          callback([entry], this);
        };
      }
    };
  });

  afterEach(() => {
    window.IntersectionObserver = RealObserver;
  });

  it.each([
    ['the current page', slides.length],
    ['another page', 0],
  ])('keeps the pinned Exit readable on %s', (_, activeTab) => {
    renderPanel(theme, activeTab);
    act(() => reportExitTab(false));

    const [tab, pinned] = screen.getAllByText('Exit');
    expect(tab.closest('[role="tab"]')).not.toBeNull();
    expect(pinned.closest('[role="tab"]')).toBeNull();
    expect(
      getContrastRatio(getComputedStyle(pinned).color, fillBehind(pinned)),
    ).toBeGreaterThanOrEqual(4.5);
    expect(fillBehind(pinned)).toBe(fillBehind(tab));
  });
});
