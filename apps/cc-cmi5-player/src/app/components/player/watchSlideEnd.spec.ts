import { watchSlideEnd } from './watchSlideEnd';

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
/** The browser tells about the bar soon after the watch began. */
const showBar = (isIntersecting = true) =>
  watchersOf(bar).forEach(({ report }) => report([{ isIntersecting }]));
/** How far below the slide the end may lie, for each watcher of it. */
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

    expect(watchersOf(end)[1].options?.root).toBe(slide);
    expect(margins()).toEqual([undefined, '0px 0px 131px']);
  });

  it('has to be seen itself while the bar is outside the window of the LMS', () => {
    watch(slide);
    // The browser tells about the size of the slide before anything is known of the bar.
    SizeWatcher.changed?.();
    showBar(false);
    expect(margins()).toEqual([undefined]);

    showBar();
    showBar(false);
    expect(margins()).toEqual([undefined, '0px 0px 131px', undefined]);
    expect(watchersOf(end).map(({ isStopped }) => isStopped)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('is measured again when a message makes the slide lower', () => {
    watch(slide);
    showBar();
    height = 540;
    SizeWatcher.changed?.();

    expect(SizeWatcher.watched[0]).toBe(slide);
    expect(margins().slice(1)).toEqual(['0px 0px 131px', '0px 0px 180px']);
    expect(watchersOf(end).map(({ isStopped }) => isStopped)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('is watched on without a break while the frame takes the same height', () => {
    watch(slide);
    showBar();
    // The width of the slide changed, and then the window with the slide in it.
    SizeWatcher.changed?.();
    height += 100;
    set({ innerHeight: 820 });
    window.dispatchEvent(new Event('resize'));

    expect(margins()).toEqual([undefined, '0px 0px 131px']);
  });

  it('tells when it comes into view and when it leaves', () => {
    watch(slide);
    showBar();
    watchersOf(end)[1].report([{ isIntersecting: false }]);
    watchersOf(end)[1].report([{ isIntersecting: true }]);

    expect(seen).toEqual([false, true]);
  });

  it('is no longer watched after the slide is left', () => {
    const stop = watch(slide);
    showBar();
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
