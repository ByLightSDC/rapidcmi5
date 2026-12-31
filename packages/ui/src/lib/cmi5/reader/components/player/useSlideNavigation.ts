import { useCallback } from 'react';
export function useSlideNavigation(
  activeTab: number,
  slideCount: number,
  setActiveTab: (index: number) => void,
) {
  const canGoPrevious = activeTab > 0;
  const canGoNext = activeTab < slideCount;

  const goToPrevious = useCallback(() => {
    if (activeTab > 0) setActiveTab(activeTab - 1);
  }, [activeTab, setActiveTab]);

  const goToNext = useCallback(() => {
    if (activeTab < slideCount) setActiveTab(activeTab + 1);
  }, [activeTab, slideCount, setActiveTab]);

  return { canGoPrevious, canGoNext, goToPrevious, goToNext };
}
