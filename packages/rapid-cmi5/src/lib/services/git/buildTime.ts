function timeOf(value: unknown) {
  const isTime = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value);
  const time = isTime ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? -Infinity : time;
}

/**
 * Settles the build time of a course that both sides saved. The later time wins,
 * a value that is no time loses to one that is, and of two such values the
 * incoming one is taken. The merge and its last check share this rule.
 */
export const joinBuildTime = (mine: unknown, theirs: unknown) =>
  timeOf(mine) > timeOf(theirs) ? mine : theirs;
