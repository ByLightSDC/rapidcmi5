import { useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider, useSelector } from 'react-redux';
import { ThemeProvider } from '@mui/material';
import RC5Player from '../components/player/RC5Player';
import { useAuContent } from '../hooks/useAuContent';
import { auJsonSel, setCourseAUProgress } from '../redux/auReducer';
import { activeTabSel, setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { AuManagerContext } from '../session/AuManager';
import { playerLightTheme } from '../styles/playerTheme';
import type { CourseAUProgress } from '../types/CourseAUProgress';
import {
  calculateProgressPercentage,
  getSlideChangedStatus,
  getCourseAUProgressFromLRS,
  markStoredProgressApplied,
  mergeRestoredProgress,
} from '../utils/CourseAUProgressHelpers';

export function progress() {
  const unit = store.getState().au.courseAUProgress;
  if (!unit) throw new Error('Lesson has not loaded');
  return unit;
}

// Check what even a full view can earn without altering the displayed lesson.
export function engage(index: number) {
  const unit = progress();
  const { slideGuid } = unit.courseStructure.slides[index];
  const copy = { ...unit, progress: structuredClone(unit.progress) };
  Object.assign(copy.progress.slideStatus[slideGuid], {
    viewed: true,
    scrolledToBottom: true,
    dwellCompleted: true,
  });
  getSlideChangedStatus(copy, slideGuid);
  return calculateProgressPercentage(copy);
}

export async function readRecord(answer: CourseAUProgress | 404 | 503) {
  Object.defineProperty(cmi5Instance, 'xapi', {
    configurable: true,
    value: {
      async getState() {
        if (typeof answer === 'number')
          throw Object.assign(new Error('Record unavailable'), {
            status: answer,
          });
        return { data: answer };
      },
    },
  });
  const saved = await getCourseAUProgressFromLRS('https://example.com/lakes');
  if (saved) {
    store.dispatch(
      setCourseAUProgress(mergeRestoredProgress(progress(), saved)),
    );
    markStoredProgressApplied();
  }
}

export function mount(
  container: HTMLElement,
  saved?: CourseAUProgress | 'pending',
) {
  store.dispatch(setActiveTab(0));
  function Lesson() {
    const { loadContent, isContentLoaded, contentErrorMessage } =
      useAuContent();
    const activeTab = useSelector(activeTabSel);
    const slides = useSelector(auJsonSel)?.slides;
    const defaults = useContext(AuManagerContext);
    // Match AuManager, which changes the index before supplying the new text.
    const [slideData, setSlideData] = useState(defaults.slideData);
    useEffect(() => {
      setSlideData(slides?.[activeTab]?.content);
    }, [activeTab, slides]);
    const load = useRef(loadContent);
    useEffect(() => {
      let mounted = true;
      load
        .current()
        .then(async () => {
          if (mounted && saved !== 'pending') await readRecord(saved ?? 404);
        })
        .catch((error) => {
          if (mounted) container.textContent = String(error);
        });
      return () => {
        mounted = false;
      };
    }, []);
    if (!isContentLoaded) return contentErrorMessage;
    return (
      <AuManagerContext.Provider value={{ ...defaults, activeTab, slideData }}>
        <RC5Player />
      </AuManagerContext.Provider>
    );
  }
  const root = createRoot(container);
  root.render(
    <Provider store={store}>
      <ThemeProvider theme={playerLightTheme}>
        <Lesson />
      </ThemeProvider>
    </Provider>,
  );
  return () => root.unmount();
}
