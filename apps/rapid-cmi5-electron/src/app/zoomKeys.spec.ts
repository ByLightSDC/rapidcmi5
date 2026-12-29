import { app, BrowserWindow } from 'electron';
import { EventEmitter } from 'events';
import App from './app';
import { addZoomKeys } from './zoomKeys';

/** Holds the zoom level as Chromium does, as a logarithm of the factor. */
class MockWebContents extends EventEmitter {
  setWindowOpenHandler = jest.fn();
  private level = 0;
  getZoomFactor() {
    return 1.2 ** this.level;
  }
  setZoomFactor(factor: number) {
    this.level = Math.log(factor) / Math.log(1.2);
  }
}

// The real file reads a version that only the build defines.
jest.mock('../environments/environment', () => ({ environment: {} }));
jest.mock('electron', () => {
  const { EventEmitter } =
    jest.requireActual<typeof import('events')>('events');
  return {
    app: Object.assign(new EventEmitter(), {
      setName: jest.fn(),
      isReady: () => false,
    }),
    screen: { getPrimaryDisplay: () => ({ workAreaSize: {} }) },
    ipcMain: { on: jest.fn() },
    session: {
      defaultSession: {
        webRequest: {
          onHeadersReceived: jest.fn(),
          onBeforeRequest: jest.fn(),
        },
        setPermissionRequestHandler: jest.fn(),
      },
    },
    BrowserWindow: class extends EventEmitter {
      webContents = new MockWebContents();
      setMenu = jest.fn();
      center = jest.fn();
      loadURL = jest.fn();
    },
  };
});

// These are the events Electron sent for real key presses on a US keyboard.
const plain = {
  type: 'keyDown',
  isAutoRepeat: false,
  isComposing: false,
  shift: false,
  control: false,
  alt: false,
  meta: false,
  location: 0,
  modifiers: [],
};
const equal = { ...plain, key: '=', code: 'Equal' };
const plus = { ...plain, key: '+', code: 'Equal', shift: true };
const minus = { ...plain, key: '-', code: 'Minus' };
const zero = { ...plain, key: '0', code: 'Digit0' };
const numpadPlus = { ...plain, key: '+', code: 'NumpadAdd', location: 3 };
const numpadMinus = { ...plain, key: '-', code: 'NumpadSubtract', location: 3 };
const numpadZero = { ...plain, key: '0', code: 'Numpad0', location: 3 };
const k = { ...plain, key: 'k', code: 'KeyK' };
const ctrl = { control: true };
const cmd = { meta: true };

const hostPlatform = process.platform;
const setPlatform = (value: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { value });

function setUp(platform: NodeJS.Platform = 'linux') {
  setPlatform(platform);
  const webContents = new MockWebContents();
  addZoomKeys(webContents);

  return {
    webContents,
    percent: () => Math.round(webContents.getZoomFactor() * 100),
    /** Sends a key and says whether it still reaches the page. */
    press: (key: Partial<Electron.Input>) => {
      const event = new Event('before-input-event', { cancelable: true });
      webContents.emit('before-input-event', event, key);
      return !event.defaultPrevented;
    },
  };
}

describe('addZoomKeys', () => {
  afterEach(() => setPlatform(hostPlatform));

  it('zooms in by the steps of the browser and stops at 500 %', () => {
    const { percent, press } = setUp();
    const seen = Array.from({ length: 11 }, () => {
      press({ ...equal, ...ctrl });
      return percent();
    });

    expect(seen).toEqual([
      110, 125, 150, 175, 200, 250, 300, 400, 500, 500, 500,
    ]);
  });

  it('zooms out by the steps of the browser and stops at 25 %', () => {
    const { percent, press } = setUp();
    const seen = Array.from({ length: 9 }, () => {
      press({ ...minus, ...ctrl });
      return percent();
    });

    expect(seen).toEqual([90, 80, 75, 67, 50, 33, 25, 25, 25]);
  });

  it.each([
    ['equals', equal, 175],
    ['plus', plus, 175],
    ['numpad plus', numpadPlus, 175],
    ['minus', minus, 125],
    ['numpad minus', numpadMinus, 125],
    ['0', zero, 100],
    ['numpad 0', numpadZero, 100],
    ['0 on a French keyboard', { ...zero, key: 'à' }, 100],
    ['0 with Shift on a French keyboard', { ...zero, shift: true }, 100],
    ['0 on a Persian keyboard', { ...zero, key: '۰' }, 100],
    ['minus on a French Bépo keyboard', { ...minus, code: 'Digit8' }, 125],
    ['equals on programmer Dvorak', { ...equal, code: 'Digit6' }, 175],
  ])('takes Ctrl with %s from 150 %%', (_name, key, expected) => {
    const { webContents, percent, press } = setUp();
    webContents.setZoomFactor(1.5);

    expect(press({ ...key, ...ctrl })).toBe(false);
    expect(percent()).toBe(expected);
  });

  it('moves to the nearest step from a level between two steps', () => {
    const { webContents, percent, press } = setUp();

    webContents.setZoomFactor(1.2);
    press({ ...equal, ...ctrl });
    expect(percent()).toBe(125);

    webContents.setZoomFactor(1.2);
    press({ ...minus, ...ctrl });
    expect(percent()).toBe(110);
  });

  it.each([
    ['equals', equal],
    ['plus', plus],
    ['minus', minus],
    ['0', zero],
    ['numpad plus', numpadPlus],
    ['numpad minus', numpadMinus],
    ['numpad 0', numpadZero],
    ['the release of Ctrl with plus', { ...plus, ...ctrl, type: 'keyUp' }],
    ['Ctrl and Alt with 0', { ...zero, ...ctrl, alt: true }],
    ['Ctrl and Meta with 0', { ...zero, ...ctrl, ...cmd }],
    ['Meta with 0', { ...zero, ...cmd }],
    ['Ctrl with underscore', { ...minus, ...ctrl, key: '_', shift: true }],
    [
      'Ctrl with Insert on the numpad',
      { ...numpadZero, ...ctrl, key: 'Insert' },
    ],
    [
      'Ctrl with a closing parenthesis',
      { ...zero, ...ctrl, key: ')', shift: true },
    ],
    [
      'Ctrl with ^, which is minus on the French 6 key,',
      { ...minus, ...ctrl, code: 'Digit6' },
    ],
    [
      'Ctrl with equals on the Lithuanian 8 key',
      { ...equal, ...ctrl, code: 'Digit8' },
    ],
    [
      'Ctrl with 3 on the 0 key of left-handed Dvorak',
      { ...zero, ...ctrl, key: '3' },
    ],
    [
      'Ctrl with ] on the 0 key of programmer Dvorak',
      { ...zero, ...ctrl, key: ']' },
    ],
    ['Ctrl with another digit', { ...zero, ...ctrl, key: '1', code: 'Digit1' }],
  ])('leaves %s to the page', (_name, key) => {
    const { webContents, percent, press } = setUp();
    webContents.setZoomFactor(1.5);

    expect(press(key)).toBe(true);
    expect(percent()).toBe(150);
  });

  it('takes Cmd with minus on any key, as Cmd sends no control byte', () => {
    const { percent, press } = setUp('darwin');

    expect(press({ ...minus, ...cmd, code: 'Digit6' })).toBe(false);
    expect(percent()).toBe(90);
  });

  it('uses Cmd on macOS and leaves Ctrl to the terminal', () => {
    const { percent, press } = setUp('darwin');

    expect(press({ ...plus, ...cmd })).toBe(false);
    expect(percent()).toBe(110);
    expect(press({ ...minus, ...ctrl })).toBe(true);
    expect(percent()).toBe(110);
    expect(press({ ...zero, ...cmd })).toBe(false);
    expect(percent()).toBe(100);
  });

  describe('after Ctrl with K', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const controlKey = {
      ...plain,
      ...ctrl,
      key: 'Control',
      code: 'ControlLeft',
      location: 1,
    };

    it.each([
      ['minus', minus],
      ['equals', equal],
      ['0', zero],
    ])('leaves Ctrl with %s to the code editor once', (_name, key) => {
      const { webContents, percent, press } = setUp();
      webContents.setZoomFactor(1.5);

      expect(press({ ...k, ...ctrl })).toBe(true);
      expect(press({ ...k, ...ctrl, type: 'keyUp' })).toBe(true);
      expect(press(controlKey)).toBe(true);
      expect(press({ ...key, ...ctrl })).toBe(true);
      expect(percent()).toBe(150);

      expect(press({ ...key, ...ctrl })).toBe(false);
      expect(percent()).not.toBe(150);
    });

    it.each([
      ['another key', { ...plain, key: 'a', code: 'KeyA' }],
      ['another key with Ctrl', { ...plain, ...ctrl, key: 'j', code: 'KeyJ' }],
      ['a second Ctrl with K', { ...k, ...ctrl }],
    ])('zooms again after %s', (_name, key) => {
      const { percent, press } = setUp();
      press({ ...k, ...ctrl });
      press(key);

      expect(press({ ...plus, ...ctrl })).toBe(false);
      expect(percent()).toBe(110);
    });

    it('zooms again when the code editor stops waiting', () => {
      const { percent, press } = setUp();
      press({ ...k, ...ctrl });
      jest.advanceTimersByTime(4999);
      expect(press({ ...plus, ...ctrl })).toBe(true);
      expect(percent()).toBe(100);

      press({ ...k, ...ctrl });
      jest.advanceTimersByTime(5000);
      expect(press({ ...plus, ...ctrl })).toBe(false);
      expect(percent()).toBe(110);
    });

    it.each([
      ['K with Caps Lock', { ...k, ...ctrl, key: 'K' }],
      ['K on a Russian keyboard', { ...k, ...ctrl, key: 'л' }],
      ['K on a Dvorak keyboard', { ...k, ...ctrl, code: 'KeyV' }],
    ])('knows %s', (_name, key) => {
      const { press } = setUp();
      press(key);

      expect(press({ ...zero, ...ctrl })).toBe(true);
    });

    it.each([
      ['K alone', k],
      ['Ctrl with T on a Dvorak keyboard', { ...k, ...ctrl, key: 't' }],
      ['Ctrl and Shift with K', { ...k, ...ctrl, key: 'K', shift: true }],
      ['Ctrl and Alt with K', { ...k, ...ctrl, alt: true }],
    ])('does not wait after %s', (_name, key) => {
      const { press } = setUp();
      press(key);

      expect(press({ ...zero, ...ctrl })).toBe(false);
    });

    it('waits after Cmd with K on macOS, not after Ctrl with K', () => {
      const { press } = setUp('darwin');

      press({ ...k, ...cmd });
      expect(press({ ...zero, ...cmd })).toBe(true);
      press({ ...k, ...ctrl });
      expect(press({ ...zero, ...cmd })).toBe(false);
    });
  });

  it('works in the main window of the app', () => {
    setPlatform('linux');
    App.main(app, BrowserWindow);
    app.emit('ready');
    const { webContents } = App.mainWindow;

    webContents.emit('before-input-event', new Event('before-input-event'), {
      ...plus,
      ...ctrl,
    });

    expect(webContents.getZoomFactor()).toBeCloseTo(1.1);
  });
});
