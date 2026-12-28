import { readFileSync } from 'fs';
import { join } from 'path';

const headings = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/** The letter spacing that the canvas style sheet gives to each level of heading. */
function getSpacing() {
  // Jest cannot parse the nested rules of the whole file, so the page gets these only.
  const rules = readFileSync(join(__dirname, 'RC5VisualEditor.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .match(/[^{}]+\{[^{}]*letter-spacing:[^{}]*\}/g);
  const style = document.createElement('style');
  style.textContent = (rules ?? []).join('\n');
  const canvas = document.createElement('div');
  canvas.className = 'mdxeditor-root-contenteditable';
  canvas.append(...headings.map((level) => document.createElement(level)));
  document.head.append(style);
  document.body.append(canvas);

  const spacing = Object.fromEntries(
    Array.from(canvas.children, (heading) => [
      heading.localName,
      getComputedStyle(heading).letterSpacing,
    ]),
  );
  style.remove();
  canvas.remove();
  return spacing;
}

describe('a heading typed on the editor canvas', () => {
  it('has the letter spacing that learners see', () => {
    expect(getSpacing()).toEqual({
      h1: '-0.048em',
      h2: '-0.035em',
      h3: '-0.035em',
      h4: '-0.035em',
      h5: '-0.035em',
      h6: '-0.035em',
    });
  });
});
