import { appendFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inspect } from 'node:util';

// Nx names the project it runs a test target for. Without that name, as in a
// direct run of Jest or Vitest, nothing is written.
const project = process.env.NX_TASK_TARGET_PROJECT;
const root = process.env.NX_WORKSPACE_ROOT ?? process.cwd();
const folder = join(root, 'test-results');
const file = join(folder, `${project}.jsonl`);

// A test can throw anything, also an object whose message is not a string.
function text(error) {
  try {
    const value =
      error?.stack || error?.message || (error ?? 'No error was given.');
    return typeof value === 'string' ? value : inspect(value);
  } catch {
    return 'The error could not be read.';
  }
}

/**
 * Writes what happens in a test run to test-results/<project>.jsonl, which
 * list-failed-tests.mjs reads. Jest and Vitest both use this class, and each
 * calls the methods it knows. An event is written as soon as the runner reports
 * it, so the file also tells how far a run came that died.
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

  // A failure counts only while its suite has no complete list of its own. An
  // attempt without an error takes back the failure of the attempt before it.
  #case(path, test, error, attempt = 1) {
    if (error === undefined && attempt === 1) return;
    this.#write(() => ({
      event: 'case',
      suite: relative(root, path),
      test,
      attempt,
      error,
    }));
  }

  #suiteEnd(path, complete, listFailures) {
    this.#write(() => ({
      event: 'suite-end',
      suite: relative(root, path),
      complete,
      failures: listFailures(),
    }));
  }

  // Jest reports each attempt of a test, with its file as the first argument.
  // Vitest reports a test once, after its last attempt.
  onTestCaseResult(test, jestResult) {
    if (jestResult) {
      const { status, fullName, failureMessages, invocations } = jestResult;
      const error = status === 'failed' ? text(failureMessages[0]) : undefined;
      this.#case(test.path, fullName, error, invocations);
    } else if (test.result().state === 'failed') {
      const error = text(test.result().errors[0]);
      this.#case(test.module.moduleId, test.fullName, error);
    }
  }

  // Jest

  onRunStart() {
    this.#begin();
  }

  onTestFileStart(test) {
    this.#suiteBegin(test.path);
  }

  onTestFileResult(test, result) {
    // The list is empty when the worker of the file died.
    const complete = result.testResults.length > 0;
    this.#suiteEnd(test.path, complete, () => {
      const failures = result.testResults
        .filter(({ status }) => status === 'failed')
        .map(({ fullName, failureMessages }) => ({
          test: fullName,
          error: text(failureMessages[0]),
        }));
      // An error outside of the tests has no test to be listed under.
      if (result.testExecError) {
        failures.unshift({
          error: text(
            failures.length ? result.testExecError : result.failureMessage,
          ),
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

  onTestSuiteResult(suite) {
    for (const error of suite.errors()) {
      this.#case(suite.module.moduleId, suite.fullName, text(error));
    }
  }

  onTestModuleEnd(module) {
    this.#endedModules.add(module.moduleId);
    this.#suiteEnd(module.moduleId, true, () => [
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
