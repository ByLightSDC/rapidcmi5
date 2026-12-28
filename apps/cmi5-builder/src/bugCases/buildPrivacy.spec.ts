import { expect, it } from 'vitest';
import { runUpload } from './upload';

it('reports the lookup stage with a concise diagnostic', async () => {
  const result = await runUpload(() => ({
    status: 403,
    body: 'sample-response-value',
  }));
  expect(result.output).toContain('Could not get courses');
  expect(result.output).not.toMatch(
    /sample-(upload|mapping|response)-value|authorization|bearer/i,
  );
  expect(result.code).toBe(1);
  expect(result.output).not.toContain('Successfully uploaded course');
});
