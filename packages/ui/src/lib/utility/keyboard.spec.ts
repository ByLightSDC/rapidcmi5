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
  let button: HTMLElement;
  const onKey = jest.fn();
  const send = (type: string, key: string, repeat = false, code = key) => {
    const event = new KeyboardEvent(type, {
      key,
      code,
      repeat,
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(event);
    return event;
  };
  /** Tells whether the button gets the press and the browser acts on it. */
  const isTaken = (key: string, repeat = false, code = key) => {
    onKey.mockClear();
    const { defaultPrevented } = send('keydown', key, repeat, code);
    expect(onKey).toHaveBeenCalledTimes(defaultPrevented ? 0 : 1);
    return !defaultPrevented;
  };

  beforeEach(() => {
    button = document.body.appendChild(document.createElement('button'));
    button.addEventListener('keydown', onKey);
    ignoreUntilReleased(send('keydown', 'Enter'));
  });
  afterEach(() => {
    send('keyup', 'Enter');
    button.remove();
  });

  it('ignores a held key, also after another key was pressed and let go', () => {
    expect(isTaken('Enter', true)).toBe(false);
    expect(isTaken('Shift')).toBe(true);
    expect(isTaken('Enter', true)).toBe(false);
    send('keyup', 'Shift');
    expect(isTaken('Enter', true)).toBe(false);
  });

  it('ends when the key is let go', () => {
    send('keyup', 'Enter');
    expect(isTaken('Enter', true)).toBe(true);
  });

  it('ends with a new press if the page missed that the key was let go', () => {
    expect(isTaken('Enter')).toBe(true);
    expect(isTaken('Enter', true)).toBe(true);
  });

  it.each(['keyup', 'keydown'])(
    'still ignores a held key after a %s of the other Enter key',
    (type) => {
      send(type, 'Enter', false, 'NumpadEnter');
      expect(isTaken('Enter', true)).toBe(false);

      expect(isTaken('Enter')).toBe(true);
      expect(isTaken('Enter', true)).toBe(true);
    },
  );

  it.each(['', 'Unidentified'])(
    'compares the key if the physical key is given as "%s"',
    (code) => {
      expect(isTaken('Enter', true, code)).toBe(false);
      expect(isTaken('Shift', false, code)).toBe(true);
      expect(isTaken('Enter', true, code)).toBe(false);
      send('keyup', 'Enter', false, code);
      expect(isTaken('Enter', true, code)).toBe(true);

      ignoreUntilReleased(send('keydown', 'Enter', false, code));
      expect(isTaken('Enter', true)).toBe(false);
    },
  );
});
