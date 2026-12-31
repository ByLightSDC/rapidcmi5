import { mergeStyleAttributes } from './mergeStyleAttributes';

it('keeps punctuation inside CSS values and lets the inner style win', () => {
  const merged = mergeStyleAttributes(
    'background-image: url("https://example.com/a;b.png"); color: red',
    'color: blue; font-family: "A:B;C"',
  );
  const style = document.createElement('span').style;
  style.cssText = merged;
  expect(style.backgroundImage).toContain('https://example.com/a;b.png');
  expect(style.fontFamily).toContain('A:B;C');
  expect(style.color).toBe('blue');
});
