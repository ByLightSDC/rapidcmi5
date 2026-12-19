import { useContext, useMemo } from 'react';
import { getScenarioDirectives } from '@rapid-cmi5/cmi5-build-common';
import { AuManagerContext } from '../../session/AuManager';

export function useLessonScenarios(kind: 'scenario' | 'consoles') {
  const { slides } = useContext(AuManagerContext);
  return useMemo(() => {
    const activities = (slides || []).flatMap((slide) =>
      typeof slide.content === 'string' && slide.content.includes(':::' + kind)
        ? getScenarioDirectives(slide.content, kind)
        : [],
    );
    return [
      ...new Map(
        activities.map((activity) => [
          activity.uuid || activity.name,
          activity,
        ]),
      ).values(),
    ];
  }, [slides, kind]);
}
