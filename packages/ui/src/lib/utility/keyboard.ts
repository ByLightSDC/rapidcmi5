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
