import { appendFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';

// Nx names the project it runs a test target for. Without that name, as in a
// direct run of Jest or Vitest, nothing is written.
const project = process.env.NX_TASK_TARGET_PROJECT;
const root = process.env.NX_WORKSPACE_ROOT ?? process.cwd();
const folder = join(root, 'test-results');
const file = join(folder, `${project}.jsonl`);

const text = (error) => error?.stack || error?.message || String(error);

/**
 * Writes what happens in a test run to test-results/<project>.jsonl, which
 * list-failed-tests.mjs reads. Jest and Vitest both use this class, and each
 * calls the methods it knows. Every event is on disk before the run goes on, so
 * the file also tells how far a run came that died.
 */
export default class TestResultsReporter {
  #endedModules = new Set();

  // A problem with the file must not change the result of the tests.
  #write(makeEvent) {
    if (!project) return;
    try {
      appendFileSync(file, `${JSON.stringify(makeEvent())}\n`);
    } catch (error) {
      console.warn(`The test results were not written: ${error.message}`);
    }
  }

  #begin() {
    if (!project) return;
    try {
      mkdirSync(folder, { recursive: true });
      rmSync(file, { force: true });
    } catch {
      // The first write reports the problem.
    }
    this.#write(() => ({ event: 'begin' }));
  }

  #suiteBegin(path) {
    this.#write(() => ({ event: 'suite-begin', suite: relative(root, path) }));
  }

  #suiteEnd(path, listFailures) {
    this.#write(() => ({
      event: 'suite-end',
      suite: relative(root, path),
      failures: listFailures(),
    }));
  }

  // Jest

  onRunStart() {
    this.#begin();
  }

  onTestFileStart(test) {
    this.#suiteBegin(test.path);
  }

  onTestFileResult(test, result) {
    this.#suiteEnd(test.path, () => {
      const failures = result.testResults
        .filter(({ status }) => status === 'failed')
        .map(({ fullName, failureMessages }) => ({
          test: fullName,
          error: failureMessages[0],
        }));
      // An error outside of the tests has no test to be listed under.
      if (result.testExecError) {
        failures.unshift({
          error: failures.length
            ? text(result.testExecError)
            : result.failureMessage,
        });
      }
      return failures;
    });
  }

  onRunComplete() {
    this.#write(() => ({ event: 'end' }));
  }

  // Vitest

  onTestRunStart() {
    this.#begin();
  }

  onTestModuleQueued(module) {
    this.#suiteBegin(module.moduleId);
  }

  onTestModuleEnd(module) {
    this.#endedModules.add(module.moduleId);
    this.#suiteEnd(module.moduleId, () => [
      ...module.errors().map((error) => ({ error: text(error) })),
      ...[...module.children.allSuites()].flatMap((suite) =>
        suite
          .errors()
          .map((error) => ({ test: suite.fullName, error: text(error) })),
      ),
      ...[...module.children.allTests('failed')].map((test) => ({
        test: test.fullName,
        error: text(test.result().errors[0]),
      })),
    ]);
  }

  onTestRunEnd(modules, unhandledErrors) {
    // Vitest does not call onTestModuleEnd for a file that it could not load.
    for (const module of modules) {
      if (module.errors().length && !this.#endedModules.has(module.moduleId)) {
        this.onTestModuleEnd(module);
      }
    }
    this.#write(() => ({ event: 'end', errors: unhandledErrors.map(text) }));
  }
}

// The reporters of a Vitest config. Nx adds its own to them. A direct run gets an
// empty list, for which Vitest takes its default reporter.
export const vitestReporters = project ? [new TestResultsReporter()] : [];
