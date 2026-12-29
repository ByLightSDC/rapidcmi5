const AdmZip = require('adm-zip');
const { existsSync, readFileSync } = require('node:fs');
const { homedir } = require('node:os');
const path = require('node:path');
const {
  loadLessonZip,
} = require('../apps/cc-cmi5-player/devServer/testLesson');

/** The folder that the development server of the player reads the lesson from. */
const testFolder = 'apps/cc-cmi5-player/src/test';

const usage = `Usage: npm run load:course-for-test [path-to-published-course.zip] [lessonIndex]

  [path-to-published-course.zip]  Path to the zip exported from the editor (default: ~/Downloads/sandbox.zip)
  [lessonIndex]                   Zero-based index of the lesson to load (default: 0)`;

/**
 * Prints a text line by line. A name in the zip can hold signs that control the
 * terminal or that look like a new message, so no such sign is printed.
 */
function printLines(print, text) {
  for (const line of text.split('\n'))
    print(line.replace(/\n|\r/g, '').replace(/\p{Cc}/gu, ''));
}

function main() {
  const [
    zipPath = path.join(homedir(), 'Downloads', 'sandbox.zip'),
    index = '0',
  ] = process.argv.slice(2);
  if (!existsSync(zipPath))
    throw new Error(`File not found: ${zipPath}\n\n${usage}`);

  printLines(console.log, `▶ Reading ${zipPath}...`);
  const bytes = readFileSync(zipPath);
  const lessons = new AdmZip(bytes)
    .getEntries()
    .map(({ entryName }) => entryName)
    .filter((name) =>
      /^compiled_course\/blocks\/[^/]+\/[^/]+\/config\.json$/.test(name),
    )
    .sort();
  const list = lessons.map((name, at) => `  [${at}] ${name}`).join('\n');
  if (lessons.length === 0)
    throw new Error(
      'No config.json found in compiled_course/blocks/<course>/<lesson>/ of the zip.',
    );
  if (!/^\d+$/.test(index) || Number(index) >= lessons.length)
    throw new Error(
      `lessonIndex ${index} out of range (found ${lessons.length} lesson(s))\n${list}`,
    );

  const lesson = lessons[Number(index)];
  const lessonDirPath = path.posix.dirname(lesson);
  printLines(
    console.log,
    `▶ Loading the lesson and its course (${lesson})...`,
  );
  loadLessonZip(
    testFolder,
    { lessonDirPath, courseDirPath: path.posix.dirname(lessonDirPath) },
    bytes,
  );

  printLines(
    console.log,
    `✅ Done!\n📄 ${testFolder}/au/config.json updated from: ${lesson}`,
  );
  if (lessons.length > 1)
    printLines(
      console.log,
      `\nℹ️  ${lessons.length} lessons found. Run with a different index to switch:\n${list}`,
    );
}

try {
  main();
} catch (error) {
  printLines(console.error, `❌ ${error.message}`);
  process.exitCode = 1;
}
