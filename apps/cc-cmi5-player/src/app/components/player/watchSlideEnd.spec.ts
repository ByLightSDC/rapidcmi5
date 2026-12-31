import { watchSlideEnd } from '@rapid-cmi5/ui/reader';

// jsdom has no layout, so a spec says what the browser would measure and see.
class Watcher {
  static all: Watcher[] = [];
  watched: Element[] = [];
  isStopped = false;
  constructor(
    readonly report: (entries: { isIntersecting: boolean }[]) => void,
    readonly options?: IntersectionObserverInit,
  ) {
    Watcher.all.push(this);
  }
  observe(element: Element) {
    this.watched.push(element);
  }
  disconnect() {
    this.isStopped = true;
  }
}

class SizeWatcher {
  static changed: (() => void) | undefined;
  static watched: Element[] = [];
  constructor(changed: () => void) {
    SizeWatcher.changed = changed;
  }
  observe(element: Element) {
    SizeWatcher.watched.push(element);
  }
  disconnect() {
    SizeWatcher.changed = undefined;
  }
}

const replaced = {
  IntersectionObserver: window.IntersectionObserver,
  ResizeObserver: window.ResizeObserver,
  innerHeight: window.innerHeight,
};
const set = (values: object) =>
  Object.entries(values).forEach(([name, value]) =>
    Object.defineProperty(window, name, {
      configurable: true,
      writable: true,
      value,
    }),
  );

const end = document.createElement('div');
const bar = document.createElement('div');
let slide: HTMLElement;
let height: number;
let seen: boolean[];
let stops: (() => void)[] = [];
const watch = (element: HTMLElement | null) => {
  const stop = watchSlideEnd(end, element, element && bar, (isInView) =>
    seen.push(isInView),
  );
  stops.push(stop);
  return stop;
};
const watchersOf = (element: Element) =>
  Watcher.all.filter(({ watched }) => watched.includes(element));
const tell = (watcher: Watcher, isIntersecting: boolean) =>
  watcher.report([{ isIntersecting }]);
const showBar = (isIntersecting = true) =>
  watchersOf(bar).forEach((watcher) => tell(watcher, isIntersecting));
/** The end in the part of the slide that the window shows. */
const showEnd = (isIntersecting: boolean) =>
  tell(watchersOf(end)[0], isIntersecting);
/** The end below the slide, in the height that the frame takes from it. */
const putEndBelow = (isIntersecting: boolean) =>
  tell(watchersOf(end).slice(-1)[0], isIntersecting);
/** The part of the page in which each watcher of the end looks for it. */
const margins = () => watchersOf(end).map(({ options }) => options?.rootMargin);

beforeEach(() => {
  Watcher.all = [];
  SizeWatcher.watched = [];
  seen = [];
  height = 589;
  slide = document.createElement('div');
  Object.defineProperty(slide, 'offsetHeight', { get: () => height });
  set({
    IntersectionObserver: Watcher,
    ResizeObserver: SizeWatcher,
    innerHeight: 720,
  });
});

afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
  set(replaced);
});

describe('the end of a slide', () => {
  it('is watched in the window where the lesson has no frame', () => {
    const stop = watch(null);

    expect(Watcher.all).toHaveLength(1);
    expect(Watcher.all[0].options).toBeUndefined();
    expect(Watcher.all[0].watched).toEqual([end]);
    stop();
    expect(Watcher.all[0].isStopped).toBe(true);
  });

  it('may lie as far below the slide as the frame takes height from it', () => {
    watch(slide);
    showBar();
    showEnd(false);
    putEndBelow(true);

    expect(watchersOf(end)[1].options?.root).toBe(slide);
    // The first part is the slide itself, which is left out here.
    expect(margins()).toEqual([undefined, '-589px 0px 131px']);
    expect(seen).toEqual([false, true]);
  });

  it('has to be seen itself while the bar is outside the window of the LMS', () => {
    watch(slide);
    showEnd(false);
    putEndBelow(true);
    showBar(false);
    expect(seen).toEqual([false]);

    showBar();
    showBar(false);
    expect(seen).toEqual([false, true, false]);
    showEnd(true);
    expect(seen).toEqual([false, true, false, true]);
  });

  it('has to be seen itself inside a slide that the LMS shows taller than the window', () => {
    watch(slide);
    showBar();
    // A short slide after Next: its end is above what the window shows.
    showEnd(false);
    putEndBelow(false);
    expect(seen).toEqual([false]);

    showEnd(true);
    expect(seen).toEqual([false, true]);
  });

  it('may not lie further below when a message makes the slide lower', () => {
    watch(slide);
    height = 540;
    SizeWatcher.changed?.();

    expect(SizeWatcher.watched[0]).toBe(slide);
    expect(margins()).toEqual([
      undefined,
      '-589px 0px 131px',
      '-540px 0px 131px',
    ]);
    expect(watchersOf(end).map(({ isStopped }) => isStopped)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('may lie less far below the slide where the frame takes less height', () => {
    height = 598;
    watch(slide);
    expect(margins()).toEqual([undefined, '-598px 0px 122px']);
  });

  it('is watched on without a break while the slide keeps its height', () => {
    watch(slide);
    // The width of the slide changed.
    SizeWatcher.changed?.();
    window.dispatchEvent(new Event('resize'));
    expect(margins()).toEqual([undefined, '-589px 0px 131px']);

    // The window changed with the slide in it.
    height += 100;
    set({ innerHeight: 820 });
    window.dispatchEvent(new Event('resize'));
    expect(margins().slice(2)).toEqual(['-689px 0px 131px']);
  });

  it('counts on while it goes from below the slide into it', () => {
    watch(slide);
    showBar();
    showEnd(false);
    putEndBelow(true);
    showEnd(true);
    putEndBelow(false);
    expect(seen).toEqual([false, true]);

    showEnd(false);
    expect(seen).toEqual([false, true, false]);
  });

  it('is no longer watched after the slide is left', () => {
    const stop = watch(slide);
    stop();
    height = 540;
    window.dispatchEvent(new Event('resize'));

    expect(SizeWatcher.changed).toBeUndefined();
    expect(Watcher.all.map(({ isStopped }) => isStopped)).toEqual([
      true,
      true,
      true,
    ]);
  });
});
