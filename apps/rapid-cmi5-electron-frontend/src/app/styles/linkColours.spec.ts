import { readFileSync } from 'fs';
import { join } from 'path';

const workspace = join(__dirname, '../../../../..');

// Both stylesheets style every link of the editor, and the one that loads last wins.
describe.each([
  'apps/rapid-cmi5-electron-frontend/src/styles.css',
  'packages/rapid-cmi5/src/lib/design-tools/rapidcmi5_mdx/editors/RC5VisualEditor.css',
])('the links of %s', (file) => {
  const css = readFileSync(join(workspace, file), 'utf8');

  it.each([
    ['at rest', 'a', '--rc-link'],
    ['under the pointer', 'a:where(:hover)', '--rc-action-hover'],
    ['once visited', 'a:where(:visited)', '--rc-link'],
  ])(
    'take the colour for the fill behind them %s',
    (_state, selector, page) => {
      const start = css.indexOf(`\n${selector} {`);
      expect(start).toBeGreaterThan(-1);
      expect(css.slice(start, css.indexOf('}', start))).toContain(
        `color: var(--rc-link-on-fill, var(${page}));`,
      );
    },
  );
});
