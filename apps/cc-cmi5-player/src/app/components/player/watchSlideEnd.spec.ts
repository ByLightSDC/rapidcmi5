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
  constructor(changed: () => void) {
    SizeWatcher.changed = changed;
  }
  observe() {
    return undefined;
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
let slide: HTMLElement;
let height: number;
let seen: boolean[];
let stops: (() => void)[] = [];
const watch = (element: HTMLElement | null) => {
  const stop = watchSlideEnd(end, element, (isInView) => seen.push(isInView));
  stops.push(stop);
  return stop;
};
const margins = () => Watcher.all.map(({ options }) => options?.rootMargin);

beforeEach(() => {
  Watcher.all = [];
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

    expect(Watcher.all[0].options?.root).toBe(slide);
    expect(margins()).toEqual(['0px 0px 131px']);
  });

  it('is measured again when a message makes the slide lower', () => {
    watch(slide);
    height = 540;
    SizeWatcher.changed?.();

    expect(margins()).toEqual(['0px 0px 131px', '0px 0px 180px']);
    expect(Watcher.all.map(({ isStopped }) => isStopped)).toEqual([
      true,
      false,
    ]);
  });

  it('is watched on without a break while the frame takes the same height', () => {
    watch(slide);
    // The width of the slide changed, and then the window with the slide in it.
    SizeWatcher.changed?.();
    height += 100;
    set({ innerHeight: 820 });
    window.dispatchEvent(new Event('resize'));

    expect(margins()).toEqual(['0px 0px 131px']);
  });

  it('tells when it comes into view and when it leaves', () => {
    watch(slide);
    Watcher.all[0].report([{ isIntersecting: false }]);
    Watcher.all[0].report([{ isIntersecting: true }]);

    expect(seen).toEqual([false, true]);
  });

  it('is no longer watched after the slide is left', () => {
    watch(slide)();
    height = 540;
    window.dispatchEvent(new Event('resize'));

    expect(SizeWatcher.changed).toBeUndefined();
    expect(Watcher.all.map(({ isStopped }) => isStopped)).toEqual([true]);
  });
});
