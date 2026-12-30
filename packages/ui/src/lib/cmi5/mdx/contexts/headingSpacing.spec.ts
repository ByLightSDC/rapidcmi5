import { readFileSync } from 'fs';
import { join } from 'path';
import { cssVariables } from '../../../styles/theme/adapters';
import { productTokens } from '../../../styles/theme/tokens';

const headings = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/** The letter spacing that the canvas style sheet gives to each level of heading. */
function getSpacing(nested = false) {
  // Jest cannot parse the nested rules of the whole file, so the page gets these only.
  const rules = readFileSync(join(__dirname, 'reading.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .match(/[^{}]+\{[^{}]*letter-spacing:[^{}]*\}/g);
  const style = document.createElement('style');
  const variables: Record<string, string> = cssVariables(
    productTokens,
    'light',
  );
  style.textContent = (rules ?? [])
    .join('\n')
    .replace(
      /var\((--rc-[a-z-]+)\)/g,
      (match, name) => variables[name] ?? match,
    );
  const canvas = document.createElement('div');
  canvas.className = 'mdxeditor-root-contenteditable';
  const body = nested ? document.createElement('div') : canvas;
  if (nested) {
    body.setAttribute('data-lexical-editor', 'true');
    const container = document.createElement('div');
    container.append(body);
    canvas.append(container);
  }
  body.append(...headings.map((level) => document.createElement(level)));
  document.head.append(style);
  document.body.append(canvas);

  const spacing = Object.fromEntries(
    Array.from(body.children, (heading) => [
      heading.localName,
      getComputedStyle(heading).letterSpacing,
    ]),
  );
  style.remove();
  canvas.remove();
  return spacing;
}

describe('a heading typed on the editor canvas', () => {
  it('uses the shared prose title and heading spacing', () => {
    expect(getSpacing()).toEqual({
      h1: '-0.048em',
      h2: '-0.035em',
      h3: '-0.035em',
      h4: '-0.035em',
      h5: '-0.035em',
      h6: '-0.035em',
    });
  });

  it('uses the slide title spacing inside the reading page', () => {
    expect(getSpacing(true)).toEqual({ ...getSpacing(), h1: '-0.046em' });
  });
});
