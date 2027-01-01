import { readImageStyle, updateImageStyle } from './imageStyle';

it('flips the named axis without changing the scale of a saved image', () => {
  const original = 'transform: scale(-2, 3);';
  const style = readImageStyle(original);
  expect(style).toMatchObject({
    isFlipHorizontal: true,
    isFlipVertical: false,
  });
  expect(updateImageStyle(original, style)).toBe(original);
  expect(
    updateImageStyle(original, {
      ...style,
      isFlipHorizontal: false,
      isFlipVertical: true,
    }),
  ).toContain('scale(2, -3)');
});
