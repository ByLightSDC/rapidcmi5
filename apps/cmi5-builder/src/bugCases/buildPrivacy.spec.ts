import { expect, it } from 'vitest';
import { runUpload } from './upload';

it('reports the lookup stage with a concise diagnostic', async () => {
  const result = await runUpload(() => ({
    status: 403,
    body: 'sample-response-value',
  }));
  expect(result.output).toContain('Could not get courses (HTTP 403)');
  expect(result.output).not.toMatch(
    /sample-(upload|mapping|response)-value|authorization|bearer/i,
  );
  expect(result.code).toBe(1);
  expect(result.output).not.toContain('Successfully uploaded course');
});

it('names the lesson and HTTP status for a refused mapping', async () => {
  let requests = 0;
  const result = await runUpload(() => {
    requests++;
    if (requests === 1) return { status: 200, body: { uuid: 'sample' } };
    if (requests === 2) return { status: 404, body: {} };
    return { status: 403, body: 'sample-response-value' };
  }, 'mapping');
  expect(result.code).toBe(1);
  expect(result.output).toContain('First lesson (HTTP 403)');
  expect(result.output).not.toMatch(
    /sample-(mapping|response)-value|authorization|bearer/i,
  );
});
