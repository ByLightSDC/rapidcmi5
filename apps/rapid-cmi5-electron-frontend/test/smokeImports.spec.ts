import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

it('takes test in every smoke spec from the page error check', () => {
  const smoke = join(__dirname, '../e2e/smoke');
  const taken = /import\s*\{[^}]*\btest\b[^}]*\}\s*from\s*'@playwright\/test'/;
  const unchecked = readdirSync(smoke, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .filter((file) => !/^support\/(test|clearAnimation)\.ts$/.test(file))
    .filter((file) => taken.test(readFileSync(join(smoke, file), 'utf8')));
  expect(unchecked).toEqual([]);
});
