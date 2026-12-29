import { resolve } from 'path';
import { defineConfig } from 'vitest/config';
import { vitestReporters } from '../../scripts/ci/test-results-reporter.mjs';

export default defineConfig({
  root: __dirname,
  // This folder has a package.json, so Vite would not read the scripts outside it.
  server: { fs: { allow: [resolve(__dirname, '../..')] } },
  resolve: {
    alias: {
      '@rapid-cmi5/cmi5-build-common': resolve(
        __dirname,
        '../../packages/common/src/index.ts',
      ),
      '@rapid-cmi5/range-api-client': resolve(
        __dirname,
        '../../libs/range/api-client/src/index.ts',
      ),
    },
  },
  test: {
    name: 'cmi5-builder',
    environment: 'node',
    reporters: vitestReporters,
    // The scripts for failed tests belong to no project, so their spec runs here.
    include: ['src/**/*.{spec,test}.{ts,tsx}', '../../scripts/ci/*.spec.mjs'],
    coverage: {
      reportsDirectory: resolve(__dirname, '../../coverage/apps/cmi5-builder'),
    },
  },
});
