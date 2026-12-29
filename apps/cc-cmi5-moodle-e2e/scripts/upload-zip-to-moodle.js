#!/usr/bin/env node
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { ask } = require('./ask');
const { parseArgs } = require('node:util');
const AdmZip = require('adm-zip');
const { JSDOM } = require('jsdom');
const { uploadTarget } = require('./target');
const { message, post, ws } = require('./moodle');

function projectId(bytes) {
  const entries = new AdmZip(bytes)
    .getEntries()
    .filter((entry) => entry.entryName === 'cmi5.xml');
  if (entries.length !== 1)
    throw new Error('Expected one cmi5.xml at the root of the zip.');
  const xml = new JSDOM(entries[0].getData().toString('utf8'), {
    contentType: 'application/xml',
  });
  try {
    const courses = xml.window.document.getElementsByTagNameNS('*', 'course');
    if (
      courses.length !== 1 ||
      courses[0].parentElement !== xml.window.document.documentElement
    )
      throw new Error('Expected one course in cmi5.xml.');
    return courses[0].getAttribute('id');
  } finally {
    xml.window.close();
  }
}

async function findProject(endpoint, wstoken, identifier) {
  const seen = new Set();
  const limit = 100;
  let match;
  for (;;) {
    const data = await ws(endpoint, wstoken, 'local_rapidcmi5_list_projects', {
      limit: String(limit),
      offset: String(seen.size),
    });
    if (!Array.isArray(data?.projects))
      throw new Error('Moodle did not return a project list.');
    for (const project of data.projects) {
      const id = project?.identifier;
      if (typeof id !== 'string' || !id.trim() || seen.has(id))
        throw new Error(
          'Missing or duplicate identifier in the Moodle project list.',
        );
      seen.add(id);
      if (id === identifier) match = project;
    }
    if (data.total == null) {
      if (data.projects.length < limit) return match;
    } else {
      const total = Number(data.total);
      if (
        !Number.isSafeInteger(total) ||
        total < seen.size ||
        (total > seen.size && !data.projects.length)
      )
        throw new Error('Incomplete Moodle project list.');
      if (seen.size === total) return match;
    }
  }
}

async function confirmProject(target, wstoken, name, version) {
  const { endpoint, projectIdentifier, courseId, activityId } = target;
  const project = await findProject(endpoint, wstoken, projectIdentifier);
  if (!project) {
    if (activityId)
      throw new Error(
        'No matching project. Check MOODLE_PROJECT_ID, or leave MOODLE_ACTIVITY_ID empty for a first upload.',
      );
    return {
      question: `Create a new project "${name}" and a new activity in Moodle course ${courseId}?`,
    };
  }
  const projectid = String(project.id);
  if (!/^[1-9]\d*$/.test(projectid))
    throw new Error('Missing Moodle project ID.');
  const detail = await ws(endpoint, wstoken, 'local_rapidcmi5_get_project', {
    projectid,
  });
  if (
    String(detail?.id) !== projectid ||
    detail?.identifier !== projectIdentifier
  )
    throw new Error(
      'Moodle project details do not match the selected course IRI.',
    );
  if (!Array.isArray(detail.deployments) || !Array.isArray(detail.versions))
    throw new Error('Missing Moodle project deployments or versions.');
  for (const deployment of detail.deployments) {
    if (
      !activityId ||
      String(deployment?.courseid) !== courseId ||
      String(deployment?.cmid) !== activityId
    )
      throw new Error(
        message(
          `Project targets course ${deployment?.courseid ?? 'unknown'}, cmid=${deployment?.cmid ?? 'unknown'}. Check MOODLE_COURSE_ID and MOODLE_ACTIVITY_ID.`,
        ),
      );
  }
  if (!detail.deployments.length && activityId)
    throw new Error(
      'Project has no deployments. Check MOODLE_PROJECT_ID, or leave MOODLE_ACTIVITY_ID empty for a first upload.',
    );
  if (
    project.currentversion === version ||
    detail.versions.some((v) => v?.version === version)
  )
    throw new Error('Choose a new version label for this project.');
  const current =
    Number(detail.currentversionid) === 0 ? 'none' : project.currentversion;
  if (!detail.name || !current)
    throw new Error('Moodle did not report the project name and version.');
  const description = message(`"${detail.name}" version ${current}`);
  const question = activityId
    ? `Replace project ${description} in Moodle course ${courseId}?`
    : `Use project ${description} and create a new activity in Moodle course ${courseId}?`;
  return { question, projectid };
}

async function upload(zip, options = {}) {
  const target = uploadTarget();
  const { endpoint, courseId, activityId, projectIdentifier, sectionId } =
    target;
  const wstoken = process.env.MOODLE_WS_TOKEN.trim();
  if (!zip) throw new Error('Specify --zip <file>.');
  const bytes = fs.readFileSync(zip);
  if (
    projectId(bytes) !== projectIdentifier ||
    (options.endpoint ?? endpoint) !== endpoint ||
    (options['course-id'] ?? courseId) !== courseId ||
    (options['project-id'] ?? projectIdentifier) !== projectIdentifier ||
    (options['section-id'] ?? sectionId) !== sectionId
  ) {
    throw new Error(
      'The package or requested destination differs from the local Moodle target.',
    );
  }
  const name =
    options['project-name'] || process.env.MOODLE_ACTIVITY_NAME || 'E2E Tests';
  const version =
    options.version?.trim() ?? `${new Date().toISOString()}-${randomUUID()}`;
  if (!version || version.length > 64)
    throw new Error('The version label must contain 1 to 64 characters.');
  const { question, projectid } = await confirmProject(
    target,
    wstoken,
    name,
    version,
  );
  console.log(
    `Upload ${path.resolve(zip)} to ${endpoint}\nCourse IRI ${projectIdentifier}\nMoodle course ${courseId}, section ${sectionId}, activity ${activityId || 'new'} (${name})`,
  );
  const answer = await ask(question + ' Type yes to upload: ');
  if (answer.toLowerCase() !== 'yes') throw new Error('Upload cancelled.');

  const form = new FormData();
  form.append('token', wstoken);
  form.append('filearea', 'draft');
  form.append(
    'file_1',
    new Blob([bytes], { type: 'application/zip' }),
    path.basename(zip),
  );
  const draft = await post(endpoint + '/webservice/upload.php', form);
  if (
    !Array.isArray(draft) ||
    draft.length !== 1 ||
    !/^[1-9]\d*$/.test(String(draft[0]?.itemid))
  )
    throw new Error('Moodle did not return a draft item id.');
  const draftitemid = String(draft[0].itemid);
  console.log(`Uploaded Moodle draft ${draftitemid}.`);
  const result = await ws(endpoint, wstoken, 'local_rapidcmi5_deploy_package', {
    draftitemid,
    project_identifier: projectIdentifier,
    project_name: name,
    version,
    'deploy_to_courses[0]': courseId,
    section_id: sectionId,
  });
  const deployed = result?.deployments;
  const cmid = String(deployed?.[0]?.cmid);
  if (
    !Array.isArray(deployed) ||
    deployed.length !== 1 ||
    deployed[0]?.status !== 'success' ||
    String(deployed[0].courseid) !== courseId ||
    !/^[1-9]\d*$/.test(cmid) ||
    !Number.isSafeInteger(Number(cmid)) ||
    cmid === '784' ||
    (activityId && cmid !== activityId) ||
    (projectid &&
      (String(result.projectid) !== projectid || result.is_new_project))
  ) {
    const rows = Array.isArray(deployed) && deployed.length ? deployed : [null];
    const details = rows.map((row) =>
      message(
        `course=${row?.courseid ?? 'unknown'} cmid=${row?.cmid ?? 'unknown'} status=${row?.status ?? 'unknown'} ${row?.errorcode ?? ''} ${row?.message ?? row?.error ?? ''}`,
      ).trim(),
    );
    throw new Error(
      `Moodle returned ${details.join(', ')}. Check the project and activity in Moodle now. Confirm course ${courseId} and MOODLE_ACTIVITY_ID (${activityId || 'new activity'}) before resetting or retrying.`,
    );
  }
  console.log(`Deployed course ${courseId}, activity cmid=${cmid}.`);
  if (!activityId) {
    console.log(
      'After the first upload, change the Moodle activity’s launch method from New window to Embedded (iframe) once.',
    );
    console.log(
      `Set MOODLE_ACTIVITY_ID=${cmid} in .env.local, then run the tests.`,
    );
  }
  return { createdActivity: !activityId };
}
module.exports = { upload };
if (require.main === module) {
  const { values } = parseArgs({
    options: Object.fromEntries(
      [
        'zip',
        'endpoint',
        'course-id',
        'project-id',
        'section-id',
        'project-name',
        'version',
      ].map((key) => [key, { type: 'string' }]),
    ),
  });
  upload(values.zip, values).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
