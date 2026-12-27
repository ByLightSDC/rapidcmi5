/**
 * @jest-environment jsdom
 */
import { ignoreUntilReleased, isInputMethodKey } from './keyboard';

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

describe('ignoreUntilReleased', () => {
  it('keeps a held key from the page until the next press of a key', () => {
    const button = document.body.appendChild(document.createElement('button'));
    const onKey = jest.fn();
    button.addEventListener('keydown', onKey);
    const press = (key: string, repeat = false) => {
      const event = new KeyboardEvent('keydown', {
        key,
        repeat,
        bubbles: true,
        cancelable: true,
      });
      button.dispatchEvent(event);
      return event;
    };
    const first = press('Enter');
    onKey.mockClear();

    ignoreUntilReleased(first);
    expect(first.defaultPrevented).toBe(true);
    expect(press('Enter', true).defaultPrevented).toBe(true);
    expect(press('Enter', true).defaultPrevented).toBe(true);
    expect(onKey).not.toHaveBeenCalled();

    expect(press('Enter').defaultPrevented).toBe(false);
    expect(press('Enter', true).defaultPrevented).toBe(false);
    expect(onKey).toHaveBeenCalledTimes(2);
  });
});
