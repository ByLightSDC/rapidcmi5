import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lister = fileURLToPath(new URL('list-failed-tests.mjs', import.meta.url));

let root;
let reporter;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'failed-tests-'));
  vi.stubEnv('NX_WORKSPACE_ROOT', root);
  vi.stubEnv('NX_TASK_TARGET_PROJECT', 'project');
  vi.resetModules();
  const { default: Reporter } = await import('./test-results-reporter.mjs');
  reporter = new Reporter();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** Runs the lister as the workflow does, and expects the same list in both places. */
function list() {
  const summaryFile = join(root, 'summary.md');
  const log = execFileSync(process.execPath, [lister], {
    cwd: root,
    env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
    encoding: 'utf8',
  });
  const summary = readFileSync(summaryFile, 'utf8');
  for (const line of log.split('\n')) expect(summary).toContain(line);
  return log;
}

const count = (text, part) => text.split(part).length - 1;

describe('Jest', () => {
  const file = { path: '' };
  const result = (fullName, invocations, error) => ({
    fullName,
    invocations,
    status: error === undefined ? 'passed' : 'failed',
    failureMessages: error === undefined ? [] : [error],
  });
  const report = (...results) => {
    for (const each of results) reporter.onTestCaseResult(file, each);
  };

  beforeEach(() => {
    file.path = join(root, 'a.spec.ts');
    reporter.onRunStart();
    reporter.onTestFileStart(file);
  });

  it('does not list a test that passed on a retry', () => {
    report(result('flaky', 1, 'Error: flaky'), result('flaky', 2));

    expect(list()).not.toContain('flaky');
  });

  it('lists a test once that failed on every attempt', () => {
    report(result('bad', 1, 'Error: one'), result('bad', 2, 'Error: two'));

    const log = list();
    expect(count(log, 'a.spec.ts > bad')).toBe(1);
    expect(log).toContain('Error: two');
  });

  it('keeps a failure when a test with the same name and error recovers', () => {
    report(
      result('same', 1, 'Error: same'),
      result('same', 2, 'Error: same'),
      result('same', 1, 'Error: same'),
      result('same', 2),
    );

    expect(count(list(), 'a.spec.ts > same')).toBe(1);
  });

  it('keeps both failures when it cannot tell which test recovered', () => {
    report(
      result('same', 1, 'Error: first'),
      result('same', 1, 'Error: second'),
      result('same', 2),
    );

    const log = list();
    expect(log).toContain('Error: first');
    expect(log).toContain('Error: second');
  });

  it('keeps each failure of a file that runs again after its worker died', () => {
    report(result('bad', 1, 'Error: pid 1'), result('bad', 1, 'Error: pid 2'));
    reporter.onTestFileResult(file, {
      testResults: [],
      testExecError: { message: 'worker died' },
      failureMessage: 'worker died',
    });

    const log = list();
    expect(log).toContain('Error: pid 1');
    expect(log).toContain('Error: pid 2');
    expect(log).toContain('worker died');
  });

  it('takes the final results of a file that finished', () => {
    const failed = result('same', 1, 'Error: same');
    report(failed, failed, result('same', 2));
    reporter.onTestFileResult(file, {
      testResults: [failed, result('same', 2)],
    });
    reporter.onRunComplete();

    expect(count(list(), 'a.spec.ts > same')).toBe(1);
  });
});

describe('Vitest', () => {
  const failedTest = (fullName, error) => ({
    fullName,
    module: { moduleId: join(root, 'a.spec.ts') },
    result: () => ({ state: 'failed', errors: [error] }),
  });
  const run = (tests, { finishes }) => {
    const module = {
      moduleId: join(root, 'a.spec.ts'),
      errors: () => [],
      children: { allSuites: () => [], allTests: () => tests },
    };
    reporter.onTestRunStart();
    reporter.onTestModuleQueued(module);
    for (const test of tests) reporter.onTestCaseResult(test);
    if (!finishes) return;
    reporter.onTestModuleEnd(module);
    reporter.onTestRunEnd([module], []);
  };

  it.each([{ finishes: true }, { finishes: false }])(
    'lists each of two tests with the same name and error, $finishes',
    (end) => {
      const error = { stack: 'Error: same' };
      run([failedTest('same', error), failedTest('same', error)], end);

      expect(count(list(), 'a.spec.ts > same')).toBe(2);
    },
  );

  it.each([{ finishes: true }, { finishes: false }])(
    'lists every test when an error is not text, $finishes',
    (end) => {
      const unreadable = {
        get stack() {
          throw new Error('no stack');
        },
      };
      run(
        [
          failedTest('object', { message: { reason: 'plain object' } }),
          failedTest('nothing', undefined),
          failedTest('unreadable', unreadable),
          failedTest('regular', new Error('Regular error')),
        ],
        end,
      );

      const log = list();
      for (const name of ['object', 'nothing', 'unreadable', 'regular']) {
        expect(count(log, `a.spec.ts > ${name}`)).toBe(1);
      }
      expect(log).toContain('plain object');
      expect(log).toContain('No error was given.');
      expect(log).toContain('Error: Regular error');
    },
  );
});

it('reads a results file with an error that is not text', () => {
  reporter.onRunStart();
  writeFileSync(
    join(root, 'test-results/project.jsonl'),
    [
      { event: 'suite-begin', suite: 'a.spec.ts' },
      { event: 'case', suite: 'a.spec.ts', test: 'one', attempt: 1, error: {} },
      {
        event: 'case',
        suite: 'a.spec.ts',
        test: 'two',
        attempt: 1,
        error: 'E',
      },
    ]
      .map((event) => JSON.stringify(event))
      .join('\n'),
  );

  const log = list();
  expect(log).toContain('a.spec.ts > one');
  expect(log).toContain('a.spec.ts > two');
});

it('ignores results from before the last run and accepts a missing file', () => {
  const startTime = '2020-01-02T00:00:00Z';
  mkdirSync(join(root, '.nx/cache'), { recursive: true });
  writeFileSync(
    join(root, '.nx/cache/run.json'),
    JSON.stringify({
      run: { startTime },
      tasks: ['old', 'missing'].map((projectName) => ({
        projectName,
        status: 1,
      })),
    }),
  );
  reporter.onRunStart();
  const old = join(root, 'test-results/old.jsonl');
  writeFileSync(old, JSON.stringify({ event: 'end', errors: ['Old error'] }));
  utimesSync(old, new Date('2020-01-01'), new Date('2020-01-01'));

  const log = list();
  expect(log).not.toContain('Old error');
  expect(count(log, 'FAILED before the first test')).toBe(2);
});
