import { MediaEventManager } from './MediaEventManager';
import { sendSlideEventVerb } from './LmsStatementManager';

jest.mock('../debug', () => ({
  logger: {
    trace: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  },
}));
jest.mock('./LmsStatementManager', () => ({ sendSlideEventVerb: jest.fn() }));
jest.mock('../redux/store', () => ({
  store: {
    getState: () => ({
      navigation: { activeTab: 1 },
      au: {
        courseAUProgress: {
          courseStructure: {
            slides: [{ slideTitle: 'Start' }, { slideTitle: 'Lakes' }],
          },
        },
      },
    }),
  },
}));

it.each(['audio', 'video'] as const)(
  'reports %s playback and each milestone once on the current slide',
  (kind) => {
    const root = document.createElement('div');
    const media = document.createElement(kind);
    media.setAttribute(`data-${kind}-id`, 'lake');
    root.append(media);
    const manager = new MediaEventManager();
    manager.attachMediaEventListeners(root);
    manager.attachMediaEventListeners(root);
    Object.defineProperty(media, 'duration', { value: 100 });
    const emit = (event: string) => media.dispatchEvent(new Event(event));
    jest.mocked(sendSlideEventVerb).mockClear();
    emit('play');
    media.currentTime = 24;
    emit('timeupdate');
    emit('pause');
    emit('play');
    for (const time of [25, 26, 76, 50, 100]) {
      media.currentTime = time;
      emit('timeupdate');
    }
    Object.defineProperty(media, 'ended', { value: true });
    emit('pause');
    emit('ended');
    expect(jest.mocked(sendSlideEventVerb).mock.calls).toEqual(
      [
        'play',
        'pause',
        'play',
        'progress_25',
        'progress_50',
        'progress_75',
        'complete',
      ].map((event) => [1, `${kind}_${event}`, 'Lakes']),
    );
  },
);

it('reports entering and leaving full screen for the video being watched', () => {
  const root = document.createElement('div');
  const video = document.createElement('video');
  root.append(video);
  new MediaEventManager().attachMediaEventListeners(root);
  jest.mocked(sendSlideEventVerb).mockClear();
  const previous = Object.getOwnPropertyDescriptor(
    document,
    'fullscreenElement',
  );
  try {
    for (const element of [video, null]) {
      Object.defineProperty(document, 'fullscreenElement', {
        value: element,
        configurable: true,
      });
      video.dispatchEvent(new Event('fullscreenchange'));
    }
    expect(jest.mocked(sendSlideEventVerb).mock.calls).toEqual([
      [1, 'video_fullscreen_enter', 'Lakes'],
      [1, 'video_fullscreen_exit', 'Lakes'],
    ]);
  } finally {
    if (previous)
      Object.defineProperty(document, 'fullscreenElement', previous);
    else Reflect.deleteProperty(document, 'fullscreenElement');
  }
});
