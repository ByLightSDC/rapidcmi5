import { fitRect, moveRect, sizeRect, startRect } from './labRect';

const desktop = { width: 1280, height: 800 };
const rect = { x: 200, y: 100, width: 600, height: 500 };

describe('the place of a floating lab window', () => {
  it('starts on the right with room for the text', () => {
    expect(startRect(desktop)).toEqual({
      x: 654,
      y: 26,
      width: 602,
      height: 600,
    });
  });

  it('opens below the lesson header', () => {
    const space = { ...desktop, headerBottom: 65 };
    expect(startRect(space).y).toBeGreaterThan(space.headerBottom);
  });

  it('starts inside a browser window with little room', () => {
    expect(startRect({ width: 930, height: 300 })).toEqual({
      x: 469,
      y: 8,
      width: 437,
      height: 284,
    });
  });

  it.each([
    ['left and top', { ...rect, x: -900, y: -900 }, { ...rect, x: 8, y: 8 }],
    [
      'right and bottom',
      { ...rect, x: 5000, y: 5000 },
      { ...rect, x: 672, y: 292 },
    ],
    [
      'too small',
      { ...rect, width: 10, height: 10 },
      { ...rect, width: 372, height: 340 },
    ],
    [
      'too large',
      { ...rect, width: 9000, height: 9000 },
      { x: 8, y: 8, width: 1264, height: 784 },
    ],
  ])('is kept inside: %s', (_name, wanted, shown) => {
    expect(fitRect(wanted, desktop)).toEqual(shown);
  });

  it('gives up the smallest size where the browser window is smaller', () => {
    expect(fitRect(rect, { width: 320, height: 256 })).toEqual({
      x: 8,
      y: 8,
      width: 304,
      height: 240,
    });
  });

  it('moves without changing the size', () => {
    expect(moveRect(rect, 12, -48, desktop)).toEqual({
      ...rect,
      x: 212,
      y: 52,
    });
  });

  it('grows to the edge and leaves the upper left corner in place', () => {
    expect(sizeRect(rect, 9000, 9000, desktop)).toEqual({
      ...rect,
      width: 1072,
      height: 692,
    });
  });
});
