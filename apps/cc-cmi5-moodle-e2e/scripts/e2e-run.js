#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ask } = require('./ask');
const { parseArgs } = require('node:util');
const { execFileSync } = require('node:child_process');
const { uploadTarget } = require('./target');
const { upload } = require('./upload-zip-to-moodle');

const root = path.resolve(__dirname, '../../..');
const { values: options } = parseArgs({
  options: {
    course: { type: 'string' },
    zip: { type: 'string' },
    config: { type: 'string', default: 'chromium' },
    yes: { type: 'boolean' },
    all: { type: 'boolean' },
    build: { type: 'boolean' },
    upload: { type: 'boolean' },
    'no-test': { type: 'boolean' },
  },
});

function run(file, ...args) {
  execFileSync(process.execPath, [file, ...args], {
    cwd: root,
    stdio: 'inherit',
  });
}
function nx(...args) {
  run(require.resolve('nx/bin/nx.js'), ...args);
}

function buildCourse(folder) {
  const { projectIdentifier } = uploadTarget();
  const input = path.resolve(folder);
  if (!fs.statSync(path.join(input, 'RC5.yaml')).isFile())
    throw new Error('Choose a course containing RC5.yaml.');
  const course = require('yaml').parse(
    fs.readFileSync(path.join(input, 'RC5.yaml'), 'utf8'),
    { prettyErrors: false },
  );
  if (course?.courseId !== projectIdentifier)
    throw new Error('The course folder differs from MOODLE_PROJECT_ID.');
  nx('build', 'cc-cmi5-player');
  nx('build', 'cmi5-builder');
  // The builder adds course files to the player directory. Keep the build clean for the next course.
  const staging = fs.mkdtempSync(path.join(root, 'dist', 'moodle-'));
  const player = path.join(staging, 'player');
  const zip = path.join(staging, 'course.zip');
  fs.cpSync(path.join(root, 'dist/apps/cc-cmi5-player'), player, {
    recursive: true,
    filter: (file) => path.basename(file) !== 'cc-cmi5-player.zip',
  });
  run(
    path.join(root, 'dist/apps/cmi5-builder/main.js'),
    'build',
    input,
    player,
    '--zip',
    zip,
  );
  return zip;
}

async function confirm(question, defaultYes = false) {
  if (options.yes || options.all) return defaultYes;
  const answer = await ask(question + (defaultYes ? ' [Y/n] ' : ' [y/N] '));
  return answer ? /^(y|yes)$/i.test(answer) : defaultYes;
}

async function editorZip() {
  if (options.zip) return options.zip;
  const downloads = path.join(os.homedir(), 'Downloads');
  const newest =
    fs.existsSync(downloads) &&
    fs
      .readdirSync(downloads)
      .filter((name) => /e2e.*\.zip$/i.test(name))
      .map((name) => path.join(downloads, name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (newest && (await confirm(`Use ${newest}?`, true))) return newest;
  return (await ask('Path to exported zip: ')).replace(/^["']|["']$/g, '');
}

async function main() {
  if (options.course !== undefined) {
    if (!options.course || options.zip !== undefined)
      throw new Error('Supply one course folder or an editor zip.');
    const result = await upload(buildCourse(options.course));
    if (result.createdActivity) return;
  } else {
    const build =
      options.build ||
      options.all ||
      (await confirm('Build and stage the player for the editor?'));
    if (build) {
      uploadTarget();
      execFileSync('bash', ['scripts/buildCmi5PlayerForEditor.sh'], {
        cwd: root,
        stdio: 'inherit',
      });
    }
    if (
      options.upload ||
      options.all ||
      (await confirm('Upload an editor zip?', build))
    ) {
      if (build && !options.zip)
        await ask(
          'Export the course with this player in the editor, then press Enter. ',
        );
      const result = await upload(await editorZip());
      if (result.createdActivity) return;
    } else if (build) console.warn('Moodle still has the previous player.');
  }
  if (
    !options['no-test'] &&
    (await confirm(`Reset bot progress and run ${options.config}?`, true))
  ) {
    nx(
      'e2e',
      'cc-cmi5-moodle-e2e',
      `--configuration=${options.config}`,
      '--skip-nx-cache',
    );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
