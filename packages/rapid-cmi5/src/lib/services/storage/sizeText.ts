/** Rounds a needed size up and a free one down, so the two never look equal by mistake. */
export function sizeText(bytes: number, round = Math.ceil) {
  const units: [string, number][] = [
    ['GB', 1_000_000_000],
    ['MB', 1_000_000],
    ['KB', 1_000],
  ];
  const [unit, size] = units.find(([, size]) => bytes >= size) ?? units[2];
  return `${(round((bytes / size) * 10) / 10).toLocaleString('en')} ${unit}`;
}
