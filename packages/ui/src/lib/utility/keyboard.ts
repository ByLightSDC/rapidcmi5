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
 * Keeps the rest of a key press away from the element that gets the focus next.
 * A key that is held down is pressed again and again, and a button would take
 * each of these presses as a click. The next press of any key works again.
 */
export function ignoreUntilReleased(event: KeyboardEvent): void {
  event.preventDefault();
  const ignoreHeldKey = (next: KeyboardEvent) => {
    if (next.repeat && next.key === event.key) {
      next.preventDefault();
      next.stopImmediatePropagation();
    } else {
      window.removeEventListener('keydown', ignoreHeldKey, true);
    }
  };
  window.addEventListener('keydown', ignoreHeldKey, true);
}
