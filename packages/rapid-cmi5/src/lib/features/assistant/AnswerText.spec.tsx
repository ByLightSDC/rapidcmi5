import { execFileSync } from 'node:child_process';

/** Draws the text with the real parser, which the test preset replaces. */
function draw(text: string, isArriving = false) {
  const code = `
    const { buildSync } = require('esbuild');
    const { outputFiles } = buildSync({
      stdin: {
        contents: \`
          import { renderToStaticMarkup } from 'react-dom/server';
          import { AnswerText } from './AnswerText';
          process.stdout.write(renderToStaticMarkup(
            <AnswerText {...JSON.parse(process.env.ANSWER)} />,
          ));
        \`,
        loader: 'tsx',
        resolveDir: process.cwd(),
      },
      alias: { '@rapid-cmi5/ui': '../../../../../ui/src/lib/styles/theme/chat.ts' },
      bundle: true, jsx: 'automatic', platform: 'node', write: false,
    });
    new Function('require', outputFiles[0].text)(require);
  `;
  const html = execFileSync(process.execPath, ['-e', code], {
    cwd: __dirname,
    encoding: 'utf8',
    env: { ...process.env, ANSWER: JSON.stringify({ text, isArriving }) },
  });
  const page = document.createElement('div');
  page.innerHTML = html;
  page.querySelectorAll('style').forEach((style) => style.remove());
  return page;
}

it('shows the text without HTML, pictures and unsafe links', () => {
  const page = draw(
    '**Two** <b onclick="x()">things</b> ![a map](https://example.com/a.png) [more](https://example.com) [run](javascript:x()) [here](/file)',
  );
  expect(page.querySelector('b, img, [onclick]')).toBeNull();
  expect(page.querySelector('strong')?.textContent).toBe('Two');
  expect(page.textContent).toContain('a map');
  const links = Array.from(page.querySelectorAll('a'));
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'https://example.com',
  ]);
  expect(links[0].target).toBe('_blank');
});

it.each([
  ['quotes', '>'.repeat(3000)],
  ['lists', '- '.repeat(3000)],
  ['emphasis', '*a _b '.repeat(1500) + 'c' + ' b_ a*'.repeat(1500)],
])('shows a text with too many nested %s as it is', (_name, deep) => {
  const text = `**Two**\n\n${deep} x`;
  const page = draw(text, true);
  expect(page.querySelector('strong, blockquote, li, em')).toBeNull();
  expect(page.textContent).toBe(text);
});

it('says the same while the text arrives', () => {
  const text = '- one *two*\n- three `four five`\n\n```\nsix  seven\n```';
  expect(draw(text, true).textContent).toBe(draw(text).textContent);
});
