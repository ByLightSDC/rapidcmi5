import { message } from '../../scripts/moodle';
import { moodleEnv } from '../moodle/env';
import { getRangeosApiToken } from './keycloakToken';

/** Minutes until a deployment auto-deletes (expirationAction:'delete'). */
const DEFAULT_EXPIRES_MIN = 30;

async function deploy(scenarioUuid: string, prefix: string) {
  const classId = `${prefix}-${Date.now()}`;
  const endDate = new Date(
    Date.now() + DEFAULT_EXPIRES_MIN * 60000,
  ).toISOString();
  const url = `${moodleEnv.devopsApiUrl.replace(/\/$/, '')}/v1/cmi5/scenarios/${encodeURIComponent(scenarioUuid)}`;
  const jwt = await getRangeosApiToken();
  console.log(
    `Lab request template=${scenarioUuid} class=${classId} count=1 scheduled deletion=${endDate}. Check this class even if the job is interrupted.`,
  );
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: jwt, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      classId,
      count: 1,
      endDate,
      expirationAction: 'delete',
    }),
  });
  if (!res.ok)
    throw new Error(
      `Deployment for ${classId} failed with HTTP ${res.status}.`,
    );
  const data = await res.json().catch(() => null);
  const jobUuid = data?.uuid ?? data?.jobId;
  if (typeof jobUuid !== 'string' || !jobUuid)
    throw new Error(`Missing deployment job for ${classId}.`);
  console.log(
    `Lab class=${classId} job=${jobUuid} remains until scheduled deletion at ${endDate}.`,
  );
  return { jobUuid, classId };
}

export function deployClassScenario() {
  return deploy(moodleEnv.classTemplate, 'e2e');
}

interface TeamDeployment {
  status?: string;
  classId?: string;
  uuid?: string;
  endDate?: string;
  schedule?: { endDate?: string };
}

async function requestTeamDeployments(name: string) {
  const url = `${moodleEnv.devopsApiUrl.replace(/\/$/, '')}/v1/cmi5/scenarios?name=${encodeURIComponent(name)}`;
  const jwt = await getRangeosApiToken();
  return fetch(url, {
    redirect: 'error',
    headers: { Authorization: jwt },
  });
}

async function readTeamDeployments(res: Response): Promise<TeamDeployment[]> {
  if (!res.ok)
    throw new Error(`Lab status request returned HTTP ${res.status}.`);
  const data = await res.json().catch(() => null);
  if (!Array.isArray(data?.data))
    throw new Error('Expected a list of team deployments.');
  return data.data;
}

export async function deployTeamScenario(name: string) {
  const existing = await readTeamDeployments(
    await requestTeamDeployments(name),
  );
  if (existing.length) {
    const details = existing.map(
      (lab) =>
        `${lab.classId ?? lab.uuid ?? 'unknown'} ends ${lab.endDate ?? lab.schedule?.endDate ?? 'at an unreported time'}`,
    );
    throw new Error(
      `Team lab "${name}" already exists. ${details.join(', ')}. Check the dashboard before retrying.`,
    );
  }
  return deploy(moodleEnv.teamTemplate, 'e2e-team');
}

export async function waitForDeployedScenarioReady(
  scenarioName: string,
  classId: string,
  opts?: { timeoutMs?: number; pollMs?: number },
): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? 12 * 60_000;
  const pollMs = opts?.pollMs ?? 5_000;
  const deadline = Date.now() + timeoutMs;
  let lastStatuses = '(none)';
  let serverErrors = 0;
  while (Date.now() < deadline) {
    const response = await requestTeamDeployments(scenarioName);
    if (response.status >= 500 && response.status < 600 && serverErrors < 3) {
      serverErrors++;
      lastStatuses = `HTTP ${response.status}`;
      await response.body?.cancel();
      await new Promise((r) => setTimeout(r, pollMs));
      continue;
    }
    serverErrors = 0;
    const recs = await readTeamDeployments(response);
    if (recs.length > 1 || (recs[0]?.classId && recs[0].classId !== classId))
      throw new Error(
        'The team name does not identify just this deployment. Check the lab list.',
      );
    lastStatuses = recs.map((r) => r.status).join(',') || '(empty)';
    if (recs.some((r) => r.status === 'Ready')) {
      console.log(
        `Team ${scenarioName} class=${classId} scenario=${recs[0].uuid ?? 'unreported'} is Ready.`,
      );
      return;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(
    `Deployed scenario "${scenarioName}" not Ready within ${timeoutMs}ms (last statuses: ${lastStatuses}).`,
  );
}

/**
 * Polls the async deploy's background job until it Completes, so the test
 * enters the Class Id at the prompt only AFTER the scenario is provisioned.
 *
 * The deploy POST QUEUES a `scheduleCmi5Class` background job and returns its
 * uuid. We poll GET {DEVOPS_API_URL}/v1/background-jobs/{uuid} until
 * state === 'Completed' (BackgroundJobStateEnum: Queued/Running/Completed/
 * Failed), failing fast on 'Failed'.
 */
export async function waitForClassDeploymentReady(
  jobUuid: string,
  opts?: { timeoutMs?: number; pollMs?: number },
): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? 10 * 60_000;
  const pollMs = opts?.pollMs ?? 5_000;
  const url = `${moodleEnv.devopsApiUrl.replace(/\/$/, '')}/v1/background-jobs/${encodeURIComponent(
    jobUuid,
  )}`;

  const deadline = Date.now() + timeoutMs;
  let lastState = '(none)';
  while (Date.now() < deadline) {
    const jwt = await getRangeosApiToken();
    const res = await fetch(url, {
      redirect: 'error',
      headers: { Authorization: jwt },
    });
    if (res.status === 401 || res.status === 403)
      throw new Error(`Lab status request returned HTTP ${res.status}.`);
    if (res.ok) {
      const job = await res.json().catch(() => null);
      if (typeof job?.state !== 'string')
        throw new Error('Missing deployment job state.');
      lastState = job.state;
      if (lastState === 'Completed') {
        console.log(`[waitForClassDeploymentReady] job ${jobUuid} Completed`);
        return;
      }
      if (lastState === 'Failed') {
        const detail = message(
          job.history?.at(-1)?.message ?? job.message,
          jwt,
        );
        throw new Error(
          `Class deployment job ${jobUuid} failed. ${detail}`.trim(),
        );
      }
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(
    `Class deploy job ${jobUuid} did not Complete within ${timeoutMs}ms (last state: "${lastState}").`,
  );
}
