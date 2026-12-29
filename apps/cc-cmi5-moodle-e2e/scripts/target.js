const path = require('node:path');
const dotenv = require('dotenv');

function readTarget(upload) {
  const file = path.resolve(__dirname, '../../../.env.local');
  const { parsed, error } = dotenv.config({ path: file });
  if (error && error.code !== 'ENOENT') throw error;
  function setting(name, optional = false) {
    const value = process.env[name]?.trim() ?? '';
    if (
      (!optional && !value) ||
      (parsed && (parsed[name]?.trim() ?? '') !== value)
    ) {
      throw new Error(
        `Missing or conflicting ${name}. Check the dedicated Moodle settings.`,
      );
    }
    return value;
  }

  const url = new URL(setting('MOODLE_BASE_URL'));
  if (
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['127.0.0.1', 'localhost'].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.href !== url.origin + '/'
  ) {
    throw new Error('MOODLE_BASE_URL must use HTTPS or a local HTTP origin.');
  }
  const courseId = setting('MOODLE_COURSE_ID');
  const activityId = setting('MOODLE_ACTIVITY_ID', upload);
  if (
    ![courseId, activityId]
      .filter(Boolean)
      .every((id) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)))
  )
    throw new Error('Set numeric MOODLE_COURSE_ID and MOODLE_ACTIVITY_ID.');
  const destination = { endpoint: url.origin, courseId, activityId };
  if (!upload) return destination;

  if (courseId === '75' || activityId === '784') {
    throw new Error(
      'Set a separate Moodle course and activity for this suite.',
    );
  }
  const projectIdentifier = setting('MOODLE_PROJECT_ID');
  const sectionId = process.env.MOODLE_SECTION_ID?.trim() || '0';
  if (
    !/^\d+$/.test(sectionId) ||
    (parsed && (parsed.MOODLE_SECTION_ID?.trim() || '0') !== sectionId)
  )
    throw new Error('Check MOODLE_SECTION_ID.');
  if (
    !/^https?:\/\/\S+$/.test(projectIdentifier) ||
    !URL.canParse(projectIdentifier)
  ) {
    throw new Error('MOODLE_PROJECT_ID must be the course IRI from RC5.yaml.');
  }
  if (!process.env.MOODLE_WS_TOKEN?.trim())
    throw new Error('Missing MOODLE_WS_TOKEN.');
  return { ...destination, projectIdentifier, sectionId };
}

module.exports = {
  target: () => readTarget(false),
  uploadTarget: () => readTarget(true),
};
