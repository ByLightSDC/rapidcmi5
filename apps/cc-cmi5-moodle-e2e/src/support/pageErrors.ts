import type { Frame, Page } from '@playwright/test';

const IGNORED = [
  /favicon/i,
  /ResizeObserver loop/i,
  /Failed to load resource/i,
];

export interface ErrorCollector {
  startLesson(): void;
  assertClean(): void;
}

export function collectPageErrors(page: Page): ErrorCollector {
  const errors: string[] = [];
  const moodle = new Set<string>();
  const player = new Set<string>();

  // A Moodle page and its embedded lesson can serve scripts from the same origin.
  function remember(frame: Frame, url: string) {
    const files = frame === page.mainFrame() ? moodle : player;
    files.add(url.split(/[?#]/, 1)[0]);
  }
  page.on('framenavigated', (frame) => remember(frame, frame.url()));
  page.on('response', (response) => {
    const request = response.request();
    if (request.resourceType() === 'script' && !request.serviceWorker())
      remember(response.frame(), response.url());
  });

  function record(kind: string, text: string, sources: string[]) {
    if (IGNORED.some((pattern) => pattern.test(text))) return;
    // Keep mixed stacks and errors without a known source. Never print launch parameters.
    const files = sources.map(
      (source) => source.replace(/:\d+:\d+$/, '').split(/[?#]/, 1)[0],
    );
    const file =
      files.find((url) => player.has(url)) ??
      files.find((url) => !moodle.has(url));
    if (files.length && !file) return;
    const location =
      file && URL.canParse(file) ? new URL(file).pathname : 'unknown source';
    errors.push(`[${kind} at ${location}] ${text}`);
  }

  page.on('pageerror', (error) => {
    const stack = error.stack?.split('\n').slice(1).join('\n');
    record(
      'pageerror',
      error.message,
      stack?.match(/https?:\/\/[^\s)]+/g) ?? [],
    );
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const { url } = msg.location();
    record('console.error', msg.text(), url ? [url] : []);
  });

  return {
    startLesson() {
      errors.length = 0;
      moodle.clear();
      player.clear();
      remember(page.mainFrame(), page.url());
    },
    assertClean() {
      if (errors.length === 0) return;
      throw new Error(
        `Player reported ${errors.length} error(s):\n  ${errors.join('\n  ')}`,
      );
    },
  };
}
