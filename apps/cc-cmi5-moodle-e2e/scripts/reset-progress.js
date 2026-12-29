#!/usr/bin/env node
const { parseArgs } = require('node:util');
const { target } = require('./target');
const { ws } = require('./moodle');

async function resetBotRegistration(options = {}) {
  const { endpoint, courseId, activityId } = target();
  const token =
    process.env.MOODLE_RESET_WS_TOKEN?.trim() ||
    process.env.MOODLE_WS_TOKEN?.trim();
  if (!token)
    throw new Error('Missing MOODLE_RESET_WS_TOKEN or MOODLE_WS_TOKEN.');
  if ((options.cmid ?? activityId) !== activityId)
    throw new Error('The activity differs from MOODLE_ACTIVITY_ID.');

  const username = process.env.MOODLE_BOT_USER?.trim();
  if (!username)
    throw new Error('Set MOODLE_BOT_USER to verify the learner before reset.');
  const configuredId = process.env.MOODLE_BOT_USER_ID?.trim();
  if ((options.user ?? configuredId) !== configuredId)
    throw new Error('Only the configured bot registration can be reset.');
  const users = await ws(endpoint, token, 'core_user_get_users_by_field', {
    field: 'username',
    'values[0]': username,
  });
  if (
    !Array.isArray(users) ||
    users.length !== 1 ||
    (users[0]?.username != null && users[0].username !== username)
  )
    throw new Error(
      `Could not resolve exactly one Moodle bot named ${username}.`,
    );
  const userId = String(users[0]?.id);
  if (!/^[1-9]\d*$/.test(userId) || (configuredId && configuredId !== userId))
    throw new Error(
      `Moodle returned userid=${userId} for ${username}. Check MOODLE_BOT_USER_ID before resetting.`,
    );
  console.log(
    `Resetting bot ${username} userid=${userId} on ${endpoint}, course ${courseId}, activity cmid=${activityId} (all AUs).`,
  );
  try {
    await ws(endpoint, token, 'mod_cmi5_reset_registration_state', {
      cmid: activityId,
      userid: userId,
    });
    console.log('Bot registration reset.');
  } catch (err) {
    if (err.code !== 'registrationnotfound') throw err;
    console.log('No existing bot registration. Already clean.');
  }
}

module.exports = { resetBotRegistration };
if (require.main === module) {
  const { values } = parseArgs({
    options: { cmid: { type: 'string' }, user: { type: 'string' } },
  });
  resetBotRegistration(values).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
