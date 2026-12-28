import { expect, it } from 'vitest';
import { runUpload } from './upload';

const lookup = { status: 200, body: { data: [] } };
const queued = { status: 202, body: { id: 'one', queueName: 'imports' } };

it.each(['transfer', 'job'])(
  'returns a failure status for a failed %s',
  async (stage) => {
    const result = await runUpload((step) => {
      if (step === 'lookup') return lookup;
      if (step === 'transfer')
        return stage === 'transfer'
          ? { status: 503, body: 'sample-response-value' }
          : queued;
      return { status: 200, body: { state: 'failed', progress: 100 } };
    });
    expect(result.code).toBe(1);
    expect(result.output).not.toMatch(
      /sample-(upload|mapping|response)-value|authorization|bearer/i,
    );
    expect(result.output).toContain(
      stage === 'transfer' ? 'Course upload failed' : 'Import job failed',
    );
    expect(result.output).not.toContain('Successfully uploaded course');
  },
);

it.each(['immediate', 'queued'])(
  'announces a completed %s upload once',
  async (kind) => {
    const result = await runUpload((step) => {
      if (step === 'lookup') return lookup;
      if (step === 'transfer' && kind === 'queued') return queued;
      return { status: 200, body: { state: 'completed' } };
    });
    expect(result.code).toBe(0);
    expect(result.output.match(/Successfully uploaded course/g)).toHaveLength(
      1,
    );
  },
);

it('requires a job reference for an accepted transfer', async () => {
  const result = await runUpload((step) =>
    step === 'lookup' ? lookup : { status: 202, body: {} },
  );
  expect(result.code).toBe(1);
  expect(result.output).toContain('Import job details are incomplete');
  expect(result.output).not.toContain('Successfully uploaded course');
});

it('keeps an existing course in place', async () => {
  const result = await runUpload(() => ({
    status: 200,
    body: { data: [{ name: 'Example', identifier: 'one' }] },
  }));
  expect(result.code).toBe(0);
  expect(result.output).toContain('Course already exists');
  expect(result.output).not.toContain('Successfully uploaded course');
});
