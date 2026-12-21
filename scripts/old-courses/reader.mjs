/**
 * Reads the stored slides with the code that the current player uses, and
 * checks that every file a slide points to is in the project and the package.
 */
import { existsSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const validator = join(
  repo,
  'packages/common/src/lib/codeValidators/markdownValidator.ts',
);

/** Builds the Markdown reader of the current code into a module and loads it. */
export async function loadReader() {
  const result = await build({
    entryPoints: [validator],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    logLevel: 'error',
  });
  const code = Buffer.from(result.outputFiles[0].text).toString('base64');
  return import(`data:text/javascript;base64,${code}`);
}

/** How many quizzes the definition of a course has, typed or made in a form. */
export function expectedQuizzes(course) {
  let count = 0;
  for (const { slides } of course.lessons) {
    for (const slide of slides) {
      if (slide.form === 'quiz') count++;
      else if (slide.text)
        count += slide.text.match(/^:{3,}quiz\b/gm)?.length ?? 0;
    }
  }
  return count;
}

/**
 * Reads the slides of one course and returns what is wrong: errors of the
 * reader, and a number of readable quizzes that differs from the definition.
 */
export function readCourse(reader, course, slides) {
  const problems = [];
  let quizzes = 0;
  for (const [path, text] of slides) {
    const errors = reader.validateMarkdownDirectives(text);
    if (errors.length) {
      problems.push(`${path}: ${errors.length} errors of the reader`);
    }
    quizzes += reader.getValidDirectiveMap(text).quiz.length;
  }
  const expected = expectedQuizzes(course);
  if (quizzes !== expected) {
    problems.push(
      `${course.name}: the reader finds ${quizzes} quizzes, ${expected} expected`,
    );
  }
  return problems;
}

const references = [
  /\b(?:src|data-caption-src|avatar)="(\.\/[^"]+)"/g,
  /\]\(<(\.\/[^>]+)>/g,
  /\]\((\.\/[^)\s]+)/g,
];

/** The files in a lesson folder that a slide points to. */
export function localReferences(text) {
  const found = new Set();
  for (const pattern of references) {
    for (const [, path] of text.matchAll(pattern)) found.add(path);
  }
  // A download activity names its files inside the downloads folder.
  for (const block of text.match(/^:{3,}download\b[\s\S]*?^:{3,}$/gm) ?? []) {
    for (const [, path] of block.matchAll(/"path": "([^"]+)"/g)) {
      found.add(`./Assets/Downloads/${path}`);
    }
  }
  return [...found];
}

/**
 * Returns the references of a course that are missing from its folder or from
 * the package. `slides` maps a path inside the course folder to its text, and
 * `packaged` is the list of files in the package, or undefined without one.
 */
export function missingAssets(course, folder, slides, packaged) {
  const problems = [];
  for (const [path, text] of slides) {
    for (const reference of localReferences(text)) {
      const lesson = dirname(path);
      const target = normalize(join(lesson, reference));
      if (target.startsWith('..') || !existsSync(join(folder, target))) {
        problems.push(`${course}/${path}: ${reference} is not in the project`);
      }
      const inPackage = relative(
        '.',
        join('compiled_course/blocks', course, target),
      )
        .split(sep)
        .join('/');
      if (packaged && !packaged.includes(inPackage)) {
        problems.push(`${course}/${path}: ${reference} is not in the package`);
      }
    }
  }
  return problems;
}
