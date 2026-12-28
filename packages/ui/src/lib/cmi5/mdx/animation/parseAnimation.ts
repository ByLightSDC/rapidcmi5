import {
  AnimationConfig,
  AnimationTrigger,
  EntranceEffect,
  ExitEffect,
} from './types/Animation.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reads the settings of one animation from the front matter of a slide.
 * @param value An entry of the list of animations
 * @returns The settings, or undefined when the editor cannot use the entry
 */
export function parseAnimation(value: unknown): AnimationConfig | undefined {
  if (!isRecord(value)) return;
  const { id, order, duration, delay, enabled, stableId, targetLabel, easing } =
    value;
  const trigger = Object.values(AnimationTrigger).find(
    (t) => t === value['trigger'],
  );
  if (
    typeof id !== 'string' ||
    typeof order !== 'number' ||
    typeof duration !== 'number' ||
    typeof delay !== 'number' ||
    typeof enabled !== 'boolean' ||
    !trigger
  )
    return;

  // Older slides use a node key. Newer slides use a directive ID.
  const targetNodeKey =
    typeof value['targetNodeKey'] === 'string' ? value['targetNodeKey'] : '';
  const directiveId =
    typeof value['directiveId'] === 'string' ? value['directiveId'] : '';
  if (!targetNodeKey && !directiveId) return;

  const directions: AnimationConfig['direction'][] = [
    'top',
    'bottom',
    'left',
    'right',
  ];
  return {
    id,
    order,
    targetNodeKey,
    directiveId,
    trigger,
    duration,
    delay,
    enabled,
    stableId: typeof stableId === 'string' ? stableId : undefined,
    targetLabel: typeof targetLabel === 'string' ? targetLabel : undefined,
    entranceEffect: Object.values(EntranceEffect).find(
      (e) => e === value['entranceEffect'],
    ),
    exitEffect: Object.values(ExitEffect).find(
      (e) => e === value['exitEffect'],
    ),
    easing: typeof easing === 'string' ? easing : undefined,
    direction: directions.find((d) => d === value['direction']),
  };
}
