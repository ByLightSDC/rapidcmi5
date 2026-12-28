import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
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
  other.listen(0, '127.0.0.1');
  await once(other, 'listening');
  try {
    const address = other.address();
    assert(address);
    assert(typeof address !== 'string');
    await openLesson();
    const isAnswered = await page.evaluate(
      (url) =>
        fetch(url, { mode: 'no-cors' }).then(
          () => true,
          () => false,
        ),
      `https://sign-on.example.com/auth?redirect_uri=http://127.0.0.1:${address.port}/`,
    );
    expect(visits).toBe(0);
    expect(isAnswered).toBe(false);
    // The case expects this one, so the guard has nothing left to report.
    expect(unexpected.splice(0)).toHaveLength(1);
  } finally {
    await promisify(other.close).call(other);
  }
});
