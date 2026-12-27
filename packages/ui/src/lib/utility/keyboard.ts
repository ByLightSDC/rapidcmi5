const inputMethodKeyCode = 229;

/**
 * Tells whether a key press belongs to an input method, such as the Enter that
 * confirms composed Japanese text. A field that acts on a key ignores such a press.
 */
export function isInputMethodKey(event: KeyboardEvent): boolean {
  // Some versions of Safari end the composition before they send the key that
  // confirms it, so only the key code still marks that key.
  return event.isComposing || event.keyCode === inputMethodKeyCode;
}

/**
 * Keeps the repeated presses of a key that is held down away from the element that
 * gets the focus next, because a button would take each of them as a click.
 * It ends when the key is let go. It also ends with a new press of the key, because
 * the page can miss that the key was let go.
 */
export function ignoreUntilReleased({ key }: KeyboardEvent): void {
  const listener = new AbortController();
  const options = { capture: true, signal: listener.signal };
  window.addEventListener(
    'keydown',
    (next) => {
      if (next.key !== key) return;
      if (next.repeat) {
        next.preventDefault();
        next.stopImmediatePropagation();
      } else {
        listener.abort();
      }
    },
    options,
  );
  window.addEventListener(
    'keyup',
    (next) => {
      if (next.key === key) listener.abort();
    },
    options,
  );
}
