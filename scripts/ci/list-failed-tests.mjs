// Names every failed test with its first error, in the log and in the summary of
// the job. It reads the files that test-results-reporter.mjs wrote and the record
// that Nx keeps of its last run, never the output of the tests.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

const MAX_ERROR_LINES = 20;
const MAX_ERROR_LENGTH = 2000;
// GitHub rejects a summary of more than 1 MiB.
const MAX_SUMMARY_BYTES = 1_000_000;

// Lines of a stack trace that point into a dependency or into Node.
const FOREIGN_FRAME = /^\s+at .*(node_modules|node:|<anonymous>).*\n?/gm;

const indent = (text, by) => text.replace(/^(?=.)/gm, by);

function shorten(error) {
  const full = stripVTControlCharacters(error ?? 'No error was given.')
    .replace(FOREIGN_FRAME, '')
    .trim();
  const short = full
    .slice(0, MAX_ERROR_LENGTH)
    .split('\n')
    .slice(0, MAX_ERROR_LINES)
    .join('\n');
  return short === full ? full : `${short}\n...`;
}

function readEvents(project) {
  const file = `test-results/${project}.jsonl`;
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        // The last line is cut when the process died while it wrote.
        return [];
      }
    });
}

function describeProject(project, failedInNx) {
  const events = readEvents(project);
  const end = events.find(({ event }) => event === 'end');
  const running = new Set();
  const found = [];
  const add = (title, error) =>
    found.push(`FAILED ${title}\n${indent(shorten(error), '  ')}`);

  for (const { event, suite, failures } of events) {
    if (event === 'suite-begin') running.add(suite);
    if (event === 'suite-end') {
      running.delete(suite);
      for (const { test, error } of failures) {
        add(
          test ? `${suite} > ${test}` : `${suite} (outside of a test)`,
          error,
        );
      }
    }
  }
  for (const error of end?.errors ?? []) add('outside of a suite', error);
  if (events.length > 0 && !end) {
    found.push('FAILED the test process ended before it finished');
  }
  for (const suite of running) found.push(`NOT FINISHED ${suite}`);
  if (failedInNx && found.length === 0) {
    found.push(
      events.length > 0
        ? 'FAILED without a failed test, see the output of the project'
        : 'FAILED before the first test, see the output of the project',
    );
  }
  return found.length > 0
    ? `${project}\n${indent(found.join('\n'), '  ')}`
    : '';
}

// Nx writes this record when it ends. A record restored from the cache of an
// earlier job does no harm, because only a job that passed saves its cache.
const record = '.nx/cache/run.json';
const failedInNx = existsSync(record)
  ? JSON.parse(readFileSync(record, 'utf8'))
      .tasks.filter(({ status }) => status !== 0)
      .map(({ projectName }) => projectName)
  : [];
const reported = existsSync('test-results')
  ? readdirSync('test-results')
      .filter((name) => name.endsWith('.jsonl'))
      .map((name) => name.slice(0, -'.jsonl'.length))
  : [];

const report =
  [...new Set([...failedInNx, ...reported])]
    .sort()
    .map((project) => describeProject(project, failedInNx.includes(project)))
    .filter(Boolean)
    .join('\n\n') ||
  'No failed test was recorded, see the output of the failed step.';

console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = Buffer.from(
    `### Failed tests\n\n${indent(report, '    ')}\n`,
  );
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    summary.length > MAX_SUMMARY_BYTES
      ? `${summary.subarray(0, MAX_SUMMARY_BYTES)}\n\nThe log of this step has the rest.\n`
      : summary,
  );
}
