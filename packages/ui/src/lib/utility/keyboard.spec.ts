/**
 * @jest-environment jsdom
 */
import { isInputMethodKey } from './keyboard';

const inputMethodKeyCode = 229;
const enterKeyCode = 13;

describe('isInputMethodKey', () => {
  it.each([
    ['during a composition', true, enterKeyCode, true],
    ['with the input method key code', true, inputMethodKeyCode, true],
    ['that Safari sends after the text', false, inputMethodKeyCode, true],
    ['typed without an input method', false, enterKeyCode, false],
  ])('judges an Enter %s', (_, isComposing, keyCode, expected) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing,
      keyCode,
    });
    expect(isInputMethodKey(event)).toBe(expected);
  });
});
