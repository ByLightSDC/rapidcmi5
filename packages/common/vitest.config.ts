import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { vitestReporters } from '../../scripts/ci/test-results-reporter.mjs';

export default defineConfig({
  root: __dirname,
  test: {
    name: 'cmi5-build-common',
    environment: 'node',
    reporters: vitestReporters,
    include: ['src/**/*.{spec,test}.{ts,tsx}'],
    coverage: {
      reportsDirectory: resolve(__dirname, '../../coverage/packages/common'),
    },
  },
});
