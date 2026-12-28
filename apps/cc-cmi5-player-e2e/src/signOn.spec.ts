import { createServer } from 'node:http';
import { expect, test } from './support/test';

test('the made-up sign-on returns only to the player', async ({
  page,
  openLesson,
  unexpected,
}) => {
  let visits = 0;
  const other = createServer((_, response) => {
    visits += 1;
    response.end();
  });
  await new Promise<void>((resolve) => {
    other.listen(4321, '127.0.0.1', resolve);
  });
  await openLesson();
  const isAnswered = await page.evaluate(
    (address) =>
      fetch(address, { mode: 'no-cors' }).then(
        () => true,
        () => false,
      ),
    'https://sign-on.example.com/auth?redirect_uri=http://127.0.0.1:4321/',
  );
  other.close();

  expect(visits).toBe(0);
  expect(isAnswered).toBe(false);
  // The case expects this one, so the guard has nothing left to report.
  expect(unexpected.splice(0)).toHaveLength(1);
});
