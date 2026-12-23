import type { FullConfig, Reporter } from '@playwright/test/reporter';
import { randomUUID } from 'node:crypto';

/**
 * Names each execution of the tests in the configuration, which Playwright
 * hands to every worker of that execution. The configuration names the first
 * one itself, but it is read only once by a runner that stays open, such as
 * the one behind an editor's test panel.
 */
export default class ExecutionReporter implements Reporter {
  onBegin(config: FullConfig) {
    config.metadata['execution'] = randomUUID();
  }

  printsToStdio() {
    return false;
  }
}
