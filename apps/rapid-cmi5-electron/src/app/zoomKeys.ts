/** The part of a window's web contents that the zoom keys use. */
interface ZoomTarget {
  on(
    event: 'before-input-event',
    listener: (event: Electron.Event, input: Electron.Input) => void,
  ): unknown;
  getZoomFactor(): number;
  setZoomFactor(factor: number): void;
}

// These are the zoom steps of Chrome, so the desktop app zooms like the web
// editor in a browser. The first and last steps are also Chromium's own limits.
const zoomSteps = [
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  0.8,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
  4,
  5,
];

// Chromium stores the zoom as a logarithm, so a factor it returns can differ
// slightly from the step that was set.
const tolerance = 0.001;

// The code editor folds with chords such as Ctrl+K followed by Ctrl+0. It waits
// this many milliseconds for the second key of a chord.
const chordTimeout = 5000;

const modifierKeys = ['Control', 'Shift', 'Alt', 'Meta'];

function isChordStart(input: Electron.Input) {
  // The key position finds K on keyboards without Latin letters.
  return (
    !input.shift && (input.key.toLowerCase() === 'k' || input.code === 'KeyK')
  );
}

function nextZoomFactor(input: Electron.Input, current: number) {
  // The typed character finds plus and minus on every keyboard layout and on
  // the numpad. It also leaves Ctrl with underscore to the terminal and Ctrl
  // with Insert, which is the numpad 0 key without Num Lock, to the page.
  switch (input.key) {
    case '+':
    case '=':
      return zoomSteps.find((step) => step > current + tolerance) ?? current;
    case '-':
      return (
        zoomSteps.filter((step) => step < current - tolerance).pop() ?? current
      );
    case '0':
      return 1;
  }
  // Some layouts, such as French, type 0 only with Shift.
  return input.code === 'Digit0' && !input.shift ? 1 : undefined;
}

/**
 * Lets Ctrl, or Cmd on macOS, with plus, minus and 0 zoom the page in, out and
 * back to 100 %. The keys are handled before the page sees them, so they work
 * whichever part of the page has focus. The key after Ctrl or Cmd with K goes to
 * the page, because it can be the second key of a chord in the code editor.
 */
export function addZoomKeys(webContents: ZoomTarget) {
  const isMac = process.platform === 'darwin';
  let chordEnd = 0;

  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || modifierKeys.includes(input.key)) {
      return;
    }

    const modifier = isMac ? input.meta : input.control;
    const otherModifier = isMac ? input.control : input.meta;
    const hasZoomModifier = modifier && !otherModifier && !input.alt;

    // Any key ends a chord, also a second K, as it does in the code editor.
    const inChord = Date.now() < chordEnd;
    const startsChord = !inChord && hasZoomModifier && isChordStart(input);
    chordEnd = startsChord ? Date.now() + chordTimeout : 0;
    if (inChord || !hasZoomModifier) {
      return;
    }

    const factor = nextZoomFactor(input, webContents.getZoomFactor());
    if (factor !== undefined) {
      event.preventDefault();
      webContents.setZoomFactor(factor);
    }
  });
}
