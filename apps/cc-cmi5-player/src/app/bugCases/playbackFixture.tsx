import { useContext, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider, useSelector } from 'react-redux';
import { ThemeProvider } from '@mui/material';
import RC5Player from '../components/player/RC5Player';
import { useAuContent } from '../hooks/useAuContent';
import { auJsonSel, setCourseAUProgress } from '../redux/auReducer';
import { activeTabSel, setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { AuManagerContext } from '../session/AuManager';
import { playerLightTheme } from '../styles/playerTheme';
import type { CourseAUProgress } from '../types/CourseAUProgress';
import {
  calculateProgressPercentage,
  getSlideChangedStatus,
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

export function mount(container: HTMLElement, saved?: CourseAUProgress) {
  store.dispatch(setActiveTab(0));
  function Lesson() {
    const { loadContent, isContentLoaded, contentErrorMessage } =
      useAuContent();
    const activeTab = useSelector(activeTabSel);
    const slides = useSelector(auJsonSel)?.slides;
    const defaults = useContext(AuManagerContext);
    const load = useRef(loadContent);
    useEffect(() => {
      let mounted = true;
      load
        .current()
        .then(() => {
          if (mounted && saved)
            store.dispatch(
              setCourseAUProgress(mergeRestoredProgress(progress(), saved)),
            );
        })
        .catch((error) => {
          if (mounted) container.textContent = String(error);
        });
      return () => {
        mounted = false;
      };
    }, []);
    if (!isContentLoaded) return <>{contentErrorMessage}</>;
    const slideData = slides[activeTab]?.content;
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
