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

const numbersOf = (value: unknown) =>
  typeof value === 'string' &&
  /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/.test(value)
    ? value.split('.').map(Number)
    : null;

/**
 * Settles the app version of a course that both sides saved with another one.
 * The newer version wins. It gives null when one of them is no plain version, and
 * then the author decides. The merge and its last check share this rule.
 */
export function joinAppVersion(mine: unknown, theirs: unknown) {
  const [own, other] = [numbersOf(mine), numbersOf(theirs)];
  if (!own || !other) return null;
  const at = own.findIndex((number, index) => number !== other[index]);
  return at >= 0 && own[at] > other[at] ? mine : theirs;
}
