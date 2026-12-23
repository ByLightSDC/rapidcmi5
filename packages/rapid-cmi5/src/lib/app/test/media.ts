/** Lets a spec choose which media queries match, because jsdom answers none. */
export function mockMedia(matches: (query: string) => boolean) {
  const listeners = new Set<() => void>();
  let answer = matches;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return answer(query);
      },
      media: query,
      addEventListener: (_type: string, run: () => void) => listeners.add(run),
      removeEventListener: (_type: string, run: () => void) =>
        listeners.delete(run),
      addListener: (run: () => void) => listeners.add(run),
      removeListener: (run: () => void) => listeners.delete(run),
    }),
  });
  return (next: (query: string) => boolean) => {
    answer = next;
    listeners.forEach((run) => run());
  };
}

export const wideWindow = () => false;
export const narrowWindow = (query: string) => query.includes('max-width: 919');
