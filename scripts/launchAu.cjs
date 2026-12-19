const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

async function main() {
  const { values } = parseArgs({
    options: {
      actor: { type: 'string' },
      au: { type: 'string', default: '0' },
      config: { type: 'string' },
      'player-url': { type: 'string' },
      'actor-homepage': { type: 'string', default: 'https://moodle.com' },
      'return-url': {
        type: 'string',
        default: 'https://lms.example.com/return',
      },
      'print-url': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`Usage: npm run launch:au -- --actor <LMS account> [--au <zero-based index>]
  --config <file>       Load a lesson config.json into the dev player before launch
  --player-url <url>    Override the local player page (default port 4201)
  --actor-homepage <url>  LMS account home page (default https://moodle.com)
  --return-url <url>    Override the LMS return URL
  --print-url           Print the launch URL instead of opening the browser

Start the dev player with npx nx serve cc-cmi5-player --port=4201.
The player uses the already staged lesson unless --config is supplied.
The LMS URL, course ID and bearer token come from NX_PUBLIC_CPT_PLAYER_URL,
NX_PUBLIC_CPT_COURSE_ID and NX_PUBLIC_CPT_TOKEN in the environment or repo .env.`);
    return;
  }

  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
  const env = process.env;
  const actorName = values.actor?.trim();
  if (!actorName) throw new Error('Supply the LMS account name with --actor.');
  const auIndex = Number(values.au);
  if (!/^\d+$/.test(values.au) || !Number.isSafeInteger(auIndex)) {
    throw new Error('--au must be a non-negative integer.');
  }
  for (const key of [
    'NX_PUBLIC_CPT_PLAYER_URL',
    'NX_PUBLIC_CPT_COURSE_ID',
    'NX_PUBLIC_CPT_TOKEN',
  ]) {
    if (!env[key]?.trim())
      throw new Error(`Missing ${key} in the environment or .env.`);
  }

  // Import the same launch request and URL rewriting used by Test in Player.
  require('ts-node').register({
    skipProject: true,
    transpileOnly: true,
    compilerOptions: { module: 'commonjs', target: 'es2022' },
  });
  const helpers =
    '../packages/rapid-cmi5/src/lib/design-tools/course-builder/modals/courses/cmi5PlayerTests';
  const { fetchLaunchUrl, rewriteLaunchHost } = require(
    helpers + '/cmi5LaunchLinks.ts',
  );
  const publicPath =
    env.NX_PUBLIC_PLAYER_PUBLIC_PATH || '/course/blocks/name/au/';
  const player = new URL(
    values['player-url'] || `http://localhost:4201${publicPath}index.html`,
  );
  if (!['http:', 'https:'].includes(player.protocol))
    throw new Error('Expected an HTTP(S) player URL.');

  if (values.config) {
    const { writeConfigViaHttp } = require(helpers + '/writeConfig.ts');
    const config = JSON.parse(readFileSync(values.config, 'utf8'));
    await writeConfigViaHttp(player.href, JSON.stringify(config));
  }
  const remote = await fetchLaunchUrl({
    lmsApiBase: env.NX_PUBLIC_CPT_PLAYER_URL.trim(),
    courseId: env.NX_PUBLIC_CPT_COURSE_ID.trim(),
    token: env.NX_PUBLIC_CPT_TOKEN.trim(),
    actorName,
    auIndex,
    registration: randomUUID(),
    actorHomePage: values['actor-homepage'],
    returnUrl: values['return-url'],
  });
  const url = rewriteLaunchHost(remote, player.href);
  if (values['print-url']) {
    console.log(url);
    return;
  }
  const opener = { darwin: 'open', linux: 'xdg-open', win32: 'rundll32.exe' }[
    process.platform
  ];
  if (!opener) throw new Error('Use --print-url on this platform.');
  try {
    execFileSync(
      opener,
      process.platform === 'win32'
        ? ['url.dll,FileProtocolHandler', url]
        : [url],
    );
  } catch {
    throw new Error('Could not open the browser. Run again with --print-url.');
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
