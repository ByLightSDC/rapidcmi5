// Names every failed test with its first error, in the log and in the summary of
// the job. It reads the files that test-results-reporter.mjs wrote and the record
// that Nx keeps of its last run, never the output of the tests.
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { inspect, stripVTControlCharacters } from 'node:util';

const MAX_ERROR_LINES = 20;
const MAX_ERROR_LENGTH = 2000;
// GitHub rejects a summary of more than 1 MiB.
const MAX_SUMMARY_BYTES = 1_000_000;

// Lines of a stack trace that point into a dependency or into Node.
const FOREIGN_FRAME = /^\s+at .*(node_modules|node:|<anonymous>).*\n?/gm;

// Nx writes this record when it ends. A record restored from the cache of an
// earlier job does no harm, because only a job that passed saves its cache.
function readNxRecord() {
  try {
    const { run, tasks } = JSON.parse(
      readFileSync('.nx/cache/run.json', 'utf8'),
    );
    return {
      startedAt: Date.parse(run.startTime),
      failedInNx: tasks
        .filter(({ status }) => status !== 0)
        .map(({ projectName }) => projectName),
    };
  } catch {
    // Without a record that can be read, the files of the reporter still count.
    return { startedAt: 0, failedInNx: [] };
  }
}

const { startedAt, failedInNx } = readNxRecord();

const indent = (text, by) => text.replace(/^(?=.)/gm, by);

function shorten(error = 'No error was given.') {
  const text = typeof error === 'string' ? error : inspect(error);
  const full = stripVTControlCharacters(text).replace(FOREIGN_FRAME, '').trim();
  const short = full
    .slice(0, MAX_ERROR_LENGTH)
    .split('\n')
    .slice(0, MAX_ERROR_LINES)
    .join('\n');
  return short === full ? full : `${short}\n...`;
}

// Takes the time and the text from one open file, so both belong to the same file.
function readResults(project) {
  let file;
  try {
    file = openSync(`test-results/${project}.jsonl`, 'r');
  } catch (error) {
    // A project that failed before its first test has no file.
    if (error.code === 'ENOENT') return '';
    throw error;
  }
  try {
    // A file from before the last run of Nx says nothing about that run.
    if (fstatSync(file).mtimeMs < startedAt) return '';
    return readFileSync(file, 'utf8');
  } finally {
    closeSync(file);
  }
}

function readEvents(project) {
  return readResults(project)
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

// Adds the result of one attempt to the failures of a suite. A retry replaces the
// attempt before it, but only when one failure can be that attempt. Tests can
// share a name, and Jest runs a file again when its worker died, so otherwise all
// failures stay and a test can be listed more than once.
function addCase(failures, { test, attempt, error }) {
  const before = failures.filter(
    (failure) => failure.test === test && failure.attempt === attempt - 1,
  );
  if (before.length === 1) failures.splice(failures.indexOf(before[0]), 1);
  if (error !== undefined) failures.push({ test, attempt, error });
}

function describeProject(project, failedInNx) {
  const events = readEvents(project);
  const end = events.find(({ event }) => event === 'end');
  // The failures so far of each suite that has not ended.
  const running = new Map();
  const found = [];
  const add = (title, error) =>
    found.push(`FAILED ${title}\n${indent(shorten(error), '  ')}`);

  const addAll = (suite, failures) => {
    for (const { test, error } of failures) {
      add(test ? `${suite} > ${test}` : `${suite} (outside of a test)`, error);
    }
  };

  for (const item of events) {
    const { event, suite } = item;
    const failuresSoFar = running.get(suite) ?? [];
    if (event === 'suite-begin') running.set(suite, []);
    if (event === 'case') addCase(failuresSoFar, item);
    if (event === 'suite-end') {
      running.delete(suite);
      if (!item.complete) addAll(suite, failuresSoFar);
      addAll(suite, item.failures);
    }
  }
  for (const error of end?.errors ?? []) add('outside of a suite', error);
  if (events.length > 0 && !end) {
    found.push('FAILED the test process ended before it finished');
  }
  for (const [suite, failures] of running) {
    addAll(suite, failures);
    found.push(`NOT FINISHED ${suite}`);
  }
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
