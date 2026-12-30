import { useContext, useMemo } from 'react';
import {
  getScenarioDirectives,
  type ScenarioContent,
} from '@rapid-cmi5/cmi5-build-common';
import { AuManagerContext } from '../../session/AuManager';

export function useLessonScenarios(kind: 'scenario' | 'consoles') {
  const { slides } = useContext(AuManagerContext);
  return useMemo(() => {
    const activities = (slides || []).flatMap((slide, slideIndex) =>
      typeof slide.content === 'string' && slide.content.includes(':::' + kind)
        ? getScenarioDirectives(slide.content, kind).map((content) => ({
            content,
            slideIndex,
          }))
        : [],
    );
    const labs = new Map<
      string,
      {
        content: ScenarioContent;
        slideIndices: number[];
      }
    >();
    for (const { content, slideIndex } of activities) {
      const key = content.uuid || content.name;
      const existing = labs.get(key);
      if (existing) {
        existing.slideIndices.push(slideIndex);
        existing.content = content;
      } else {
        labs.set(key, { content, slideIndices: [slideIndex] });
      }
    }
    return [...labs.values()];
  }, [slides, kind]);
}
